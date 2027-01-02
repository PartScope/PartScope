import type { BuildRoute } from '../features/atlas/case-profile.ts'
import type { CardBracket } from '@partscope/fit/types'
import type { DialogName } from './Dialogs.tsx'
import { FeedbackButton, AskForModel, useFeedbackTarget } from '../shared/Feedback.tsx'
import type { IndexedProduct } from '../platform/products.ts'
import { $t, msgText } from '@partscope/i18n'
import { LanguageSwitch, useLocale } from '@partscope/i18n/react'
import { atlasShell } from '../features/atlas/shell.ts'
import {
  atlasProfile,
  buildPath,
  buildRoute,
  catalogEditionId,
  catalogProfileId,
  catalogShellOff,
} from '../features/atlas/case-profile.ts'
import { useBayPicker } from '../features/atlas/BayPicker.tsx'
import { productFinish } from '@partscope/fit/finishes'
import { microscope, chipIndex } from '@partscope/renderer/microscopy'
import React, { useState, useEffect, useRef, useLayoutEffect } from 'react'

import {
  CodeXml,
  Box,
  Heart,
  Columns2,
  Search,
  LayoutGrid,
  CircleHelp,
  ChevronRight,
  ChevronLeft,
  SlidersHorizontal,
  Plus,
  Check,
  Database,
  Fan,
  MonitorDown,
  Network,
  Ellipsis,
  UsersRound,
} from 'lucide-react'

import { usePager } from '../shared/usePager.ts'
import { commonParts } from '@partscope/renderer/recipes/relations'
import { catalogPath, resolvePartId, resolveSite } from '@partscope/renderer/chip-sites'
import { Stage, IconBtn } from '../features/atlas/Stage.tsx'
import { ViewBoundary } from '../shared/ViewBoundary.tsx'
import { profileFor } from '@partscope/renderer/boards'
import Dialogs from './Dialogs.tsx'
import products, { byId, cats, match } from '../platform/data.ts'
import { usePartVisibility } from '../features/atlas/PartVisibility.tsx'
import { ProductInfo } from '../features/atlas/ProductInfo.tsx'

import '../styles.css'
import '../features/atlas/atlas.css'
import '../features/atlas/pairs.css'
import './shell.css'
import { browseButtons, followSelection } from '../shared/navigation.ts'
import './workspace.css'
import './atlas-layout.css'
import { PanelsTopLeft, Wrench, ListTodo, PcCase } from 'lucide-react'
const Builder = React.lazy(() => import('../features/builder/Builder.tsx'))
const Board = React.lazy(() => import('../features/community/Board.tsx'))
const studio = import.meta.env.MODE === 'studio'
const Workshop = studio ? React.lazy(() => import('@partscope/workshop')) : null
const DieLens = React.lazy(() => import('../features/atlas/DieLens.tsx'))
const emptySelection: IndexedProduct = {
  id: '',
  brand: '',
  name: 'PartScope',
  type: -1,
  parts: [],
  tags: [],
  specs: [],
  _bundle: { source: '', version: '' },
}
type Route = (
  BuildRoute | { area: 'catalog' | 'workshop' | 'live' | 'community'; id: string; tab?: string }
) & {
  die?: string
  mate?: string
}
type InstallPrompt = Event & { prompt: () => Promise<void> }
const installPrompt = (event: unknown): event is InstallPrompt =>
  event instanceof Event && 'prompt' in event && typeof event.prompt === 'function'
const localKey = () => location.hash.slice(1).split('/')[0]
const Live = studio ? React.lazy(() => import('../features/live/Live.tsx')) : null
function currentArea(): Route {
  const [a = '', id, tab, finish, caseProfile, modifier] = location.hash.slice(1).split('/')
  if (a === 'build') return buildRoute(id, tab, finish, caseProfile, modifier)
  if (a === 'community') return { area: 'community', id: id || '' }
  if (studio && (a === 'live' || a === 'progress' || a === 'workshop'))
    return { area: a === 'progress' ? 'live' : a, id: id || (a === 'workshop' ? 'unify-x' : 'current'), tab }
  const item = byId(a),
    mate = id === 'pair' && byId(tab)
  if (id === 'die' && item && microscope(item)?.dies?.some((d: { id: string }) => d.id === tab))
    return { area: 'catalog', id: a, die: tab }
  if (item && mate && commonParts(item, mate).length) return { area: 'catalog', id: item.id, mate: mate.id }
  return { area: 'catalog', id: item?.id || products[0]?.id || '' }
}
if (
  studio &&
  /^#[a-z0-9_-]+\/(identity|sources|board|facts|align|bom|model|review|release|stock)(\/|$)/.test(
    location.hash,
  )
)
  history.replaceState(null, '', '#workshop/' + location.hash.slice(1))

import { GpuSupportIcon } from '../shared/GpuSupportIcon.tsx'
import { asset } from '../platform/preview.ts'
export { asset }
const art = [
  <>
    <rect x="3" y="2" width="18" height="20" rx="2" />
    <rect x="6" y="5" width="7" height="7" rx="1" />
    <path d="M16 5v7m2-7v7M6 15h12M6 18h8" />
  </>,
  <>
    <rect x="5" y="5" width="14" height="14" rx="2" />
    <path d="M8 2v3m4-3v3m4-3v3M8 19v3m4-3v3m4-3v3M2 8h3m-3 4h3m-3 4h3m14-8h3m-3 4h3m-3 4h3" />
    <rect x="9" y="9" width="6" height="6" rx=".5" />
  </>,
  <>
    <path d="M1 4v15m0-13h20q1 0 1 1v9q0 1-1 1H1m4 0v2h10v-2" />
    <circle cx="7.5" cy="11.5" r="3" />
    <circle cx="16.5" cy="11.5" r="3" />
  </>,
  <>
    <path d="M2 6h20v5l-1 1 1 1v4H2v-4l1-1-1-1ZM5 9v4m3-4v4m4-4v4m4-4v4m3-4v4M5 17v2m3-2v2m3-2v2m5-2v2m3-2v2" />
  </>,
  <>
    <rect x="5" y="2" width="14" height="20" rx="2" />
    <circle cx="12" cy="10" r="4" />
    <path d="m9 13 3-3m-4 8h1m3 0h4" />
  </>,
  null,
  <>
    <rect x="2" y="4" width="20" height="16" rx="2" />
    <circle cx="9" cy="12" r="4.25" />
    <path d="M16 9h3v5h-3zM16 17h3M9 10v4m-2-2h4" />
  </>,
]
function Category({ i }: { i: number }) {
  return i === 11 ? (
    <GpuSupportIcon />
  ) : i === 9 || i === 10 ? (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.55"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {i === 9 ? (
        <>
          <rect x="2" y="4" width="20" height="16" rx="2" />
          <path d="M2 12h20M6 8h7m-7 8h7m4-8h1m-1 8h1" />
        </>
      ) : (
        <>
          <path d="M1.5 3H5v18M5 6h16v10H5m3 0v2h8v-2m-6-7h4v4h-4zM18 9v4" />
        </>
      )}
    </svg>
  ) : i === 8 ? (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.55"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M3 4h18M3 7.5h18M3 11h18M3 14.5h18M6 3v12c0 3 2 4 4 4h6m2-16v12a4 4 0 0 1-4 4M8 21h8" />
    </svg>
  ) : i === 7 ? (
    <PcCase />
  ) : i === 5 ? (
    <Fan />
  ) : (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.55"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {art[i]}
    </svg>
  )
}
function read(key: string, init: string[]) {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem('ps:' + key) ?? 'null')
    return Array.isArray(raw) && raw.every((value: unknown) => typeof value === 'string') ? raw : init
  } catch {
    return init
  }
}
export function local(key: string, init: string[]) {
  const [value, set] = useState(() => read(key, init))
  useEffect(() => {
    try {
      localStorage.setItem('ps:' + key, JSON.stringify(value))
    } catch {}
  }, [value])
  return [value, set] as const
}
function fromHash(): [IndexedProduct, number, number] {
  const h = location.hash.slice(1).split('/')
  if (!products[0]) return [emptySelection, -1, 0]
  const product = byId(currentArea().id) || products[0],
    k: number = h[1] === 'die' ? chipIndex(product, h[2]) : Number(h[1])
  const index = resolvePartId(product, k)
  const layout =
    atlasProfile(product, catalogProfileId(location.hash), catalogEditionId(location.hash)) ||
    atlasShell(product, catalogShellOff(location.hash))
  const selected = layout?.blocked(index) ? -1 : index
  const n = /^p[1-9]\d{0,2}$/.test(h[2] ?? '') ? Number(h[2]?.slice(1)) : 0
  return [product, selected, resolveSite(product, selected, n)?.n || 0]
}
export default function App({
  revision,
  catalogPending,
}: {
  revision: number
  catalogPending: React.ReactNode
}) {
  const locale = useLocale()
  const [[p, selected, siteIndex], setActive] = useState(fromHash)
  const bayPicker = useBayPicker(p, products)
  const [plates, pickPlate] = useState<Record<string, string>>({})
  const nativePlate = p.rig?.info?.profile
  const brackets: Record<string, CardBracket> | undefined = p.rig?.info?.brackets
  const plate =
    brackets?.[plates[p.id] ?? '']?.profile ||
    (nativePlate && brackets?.[nativePlate] ? 'original' : nativePlate)
  const choosePlate = (next: string) => pickPlate((prior) => ({ ...prior, [p.id]: next }))
  const [route, navigate] = useState(currentArea)
  const inCatalog = route.area === 'catalog'
  const finishId = location.hash.match(/\/finish\/([a-z][a-z0-9_-]*)$/)?.[1]
  const editionId = catalogEditionId(location.hash)
  const profileId = catalogProfileId(location.hash)
  const caseLayout = React.useMemo(
    () => atlasProfile(p, profileId, editionId, finishId),
    [p, profileId, editionId, finishId],
  )
  const finish = productFinish(p, caseLayout?.edition?.finish ?? finishId)
  const finishSuffix = finish && finish.id !== p.rig?.finishes?.default ? '/finish/' + finish.id : ''
  const bare = inCatalog && catalogShellOff(location.hash)
  const shellLayout = React.useMemo(() => atlasShell(p, bare), [p, bare])
  const effectiveLayout = caseLayout || shellLayout
  const layoutSuffix = (caseLayout?.suffix || '') + (shellLayout?.bare ? '/shell/off' : '')
  const suffix = layoutSuffix + finishSuffix
  useFeedbackTarget(
    inCatalog && !catalogPending && p._bundle.scope === 'public' && !p.draft && !p.trial
      ? () => ({
          type: 'model',
          name: [$t(p.brand), $t(p.name)].filter(Boolean).join(' '),
          version: 'v' + p._bundle.version,
          part: selected >= 0 ? $t(p.parts[selected]?.[0]) : undefined,
          cover: asset(p),
          url: 'https://partscope.madtom.us/' + catalogPath(p, selected, siteIndex) + suffix,
        })
      : null,
  )
  function chooseShell(off: boolean) {
    const next = atlasShell(p, off)
    if (!next || next.bare === shellLayout?.bare) return
    const part = next.blocked(selected) ? -1 : selected
    const site = part === -1 ? 0 : siteIndex
    history.replaceState(
      null,
      '',
      catalogPath(p, part, site) + (next.bare ? '/shell/off' : '') + finishSuffix,
    )
    setActive([p, part, site])
  }
  function chooseProfile(id: string) {
    const next = atlasProfile(p, id, caseLayout?.edition?.id)
    if (!next || next.active.id === caseLayout?.active.id) return
    const part = next.blocked(selected) ? -1 : selected
    history.replaceState(null, '', catalogPath(p, part, siteIndex) + next.suffix + finishSuffix)
    setActive([p, part, siteIndex])
  }
  function chooseEdition(id: string) {
    const next = atlasProfile(p, profileId, id)
    if (!next?.edition || next.edition.id !== id || id === caseLayout?.edition?.id) return
    const part = next.blocked(selected) ? -1 : selected
    const site = part < 0 ? 0 : siteIndex
    history.replaceState(null, '', catalogPath(p, part, site) + next.suffix)
    setActive([p, part, site])
  }
  function selectFinish(id: string) {
    const next = productFinish(p, id)
    if (!next) return
    history.replaceState(
      null,
      '',
      catalogPath(p, selected, siteIndex) +
        layoutSuffix +
        (next.id === p.rig?.finishes?.default ? '' : '/finish/' + next.id),
    )
    navigate(currentArea())
  }
  const inQueue = route.area === 'workshop' && route.id === 'crew'
  const queueProject = useRef('')
  const resolving = !!catalogPending
  const liveProject = useRef<string | undefined>(undefined),
    visited = useRef<Partial<Record<Route['area'], boolean>>>({}),
    previous = useRef<Record<string, string>>({ id: p.id })
  visited.current[route.area] = true
  if (route.area === 'workshop' && !inQueue) {
    previous.current[route.id] = location.hash
    previous.current.workshopId = route.id
  }
  const [tab, setTab] = useState(0),
    [full, setFull] = useState(false),
    [modal, writeModal] = useState<DialogName>(route.mate ? 'pair' : '')
  const [favorite, favs] = local('favorites', []),
    [savedCompare, setCompare] = local('compare', [])
  const compare = [...new Set(savedCompare.filter((id) => byId(id)))]
  const [compareType, setCompareType] = useState(p.type)
  useEffect(() => {
    setCompareType(p.type)
  }, [p.type])
  const [filtered, setFiltered] = useState<string[] | null>(null),
    [toast, message] = useState(''),
    [canInstall, setInstall] = useState<InstallPrompt | null>(() =>
      'psPrompt' in window && installPrompt(window.psPrompt) ? window.psPrompt : null,
    )
  const [installApps, apps] = local('apps', [])
  const [partQuery, setPartQuery] = useState('')
  const timeout = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const notify = (s: string) => {
    clearTimeout(timeout.current)
    message(s)
    timeout.current = setTimeout(() => message(''), 2400)
  }
  useEffect(() => () => clearTimeout(timeout.current), [])
  // Keep an open workshop and any selection intact during a registry refresh.
  // Rebind only if this version, or its comparison partner, has changed.
  useLayoutEffect(() => {
    const active = byId(p.id)
    if (active === p && (!route.mate || byId(route.mate))) return
    if (!inCatalog) {
      setActive([active || products[0] || emptySelection, -1, 0])
      return
    }
    if (!products.length) return
    if (!p.id) {
      // First publication of a delayed catalog must keep the deep link, selection
      // and any search the user has already typed.
      const next = currentArea()
      setActive(fromHash())
      navigate(next)
      if (next.mate) writeModal('pair')
      return
    }
    if (!active) {
      const next = products.find((q) => q.type === p.type) || products[0]
      if (!next) return
      history.replaceState(history.state, '', '#' + next.id)
      notify(msgText('phrases.disabledSwitchedTo', p.name, next.name))
    } else if (route.mate && !byId(route.mate)) {
      history.replaceState(history.state, '', '#' + p.id)
    }
    setActive(fromHash())
    navigate(currentArea())
    setFiltered(null)
    setTab(0)
    writeModal('')
  }, [revision])
  const all = products.filter((x) => x.type === p.type)
  const [term, searchShelf] = useState('')
  const [wide, setWide] = useState(() => matchMedia('(min-width:1280px)').matches)
  useEffect(() => {
    const media = matchMedia('(min-width:1280px)'),
      onChange = () => setWide(media.matches)
    media.addEventListener('change', onChange)
    return () => media.removeEventListener('change', onChange)
  }, [])
  useEffect(() => {
    searchShelf('')
  }, [p.type])
  const pool = filtered ? all.filter((x) => filtered.includes(x.id)) : all
  const list = term && wide ? pool.filter((x) => match(x, term)) : pool
  const elsewhere = !list.length && term.trim() && wide ? products.find((x) => match(x, term)) : undefined
  function setModal(name: DialogName) {
    if (route.mate && name !== 'pair') {
      history.replaceState(null, '', catalogPath(p, selected, siteIndex))
      navigate({ area: 'catalog', id: p.id })
    }
    writeModal(name)
  }
  const handleRoute = () => {
    const next = currentArea()
    if (next.area === 'community' && inCatalog)
      previous.current.catalog = catalogPath(p, selected, siteIndex) + suffix
    navigate(next)
    writeModal(next.mate ? 'pair' : '')
    setFull(false)
    if (next.area === 'catalog') {
      const target = fromHash()
      setActive(target)
      if (target[0] !== p) {
        setTab(0)
        setFiltered(null)
      }
    }
  }
  function manage() {
    try {
      sessionStorage.setItem('ps:return', location.hash || '#' + p.id)
    } catch {}
    location.hash = '#packages' + (p.id ? '/' + p.id : '')
  }
  function switchTo(area: string) {
    if (area === 'community') {
      location.hash = '#community'
      return
    }
    if (area === 'catalog' && !products.length) {
      if (resolving) {
        if (inCatalog) setModal('catalog')
        else location.hash = previous.current.catalog || '#'
        return
      }
      manage()
      return
    }
    if (area === 'build') {
      if (inCatalog) previous.current.catalog = location.hash || '#' + p.id
      location.hash = '#build'
      return
    }
    if (area === 'queue') {
      if (inCatalog) previous.current.catalog = location.hash || '#' + p.id
      const target =
        inCatalog && p.modelReview
          ? p.id
          : route.area === 'live' && byId(liveProject.current)?.modelReview
            ? liveProject.current
            : inQueue
              ? route.tab
              : ''
      location.hash = '#workshop/crew' + (target ? '/' + target : '')
      return
    }
    if (area === route.area && !inQueue) {
      if (area === 'catalog') setModal('catalog')
      return
    }
    const item =
      inCatalog || route.area === 'build' || route.area === 'community'
        ? p.id || (inCatalog && localKey()) || previous.current.workshopId || ''
        : inQueue
          ? queueProject.current || previous.current.workshopId || liveProject.current || p.id
          : route.id === 'current'
            ? liveProject.current || p.id
            : route.id
    if (area === 'catalog')
      location.hash = byId(item) && item !== p.id ? '#' + item : previous.current.catalog || '#' + p.id
    else {
      if (inCatalog) previous.current.catalog = location.hash || '#' + p.id
      location.hash =
        area === 'workshop'
          ? (item && previous.current[item]) || (item ? '#workshop/' + item + '/model' : '#workshop')
          : '#live/' + (route.area === 'workshop' ? item : 'current')
    }
  }
  useEffect(() => {
    function keys(e: KeyboardEvent) {
      if (
        !inCatalog ||
        route.die ||
        ['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target instanceof Element ? e.target.tagName : '')
      )
        return
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setModal('search')
      }
      if (e.key === '/' && !modal && !e.ctrlKey && !e.metaKey) {
        e.preventDefault()
        setModal('search')
      }
    }
    const prompt = (e: Event) => {
      if (!installPrompt(e)) return
      e.preventDefault()
      setInstall(e)
    }
    window.addEventListener('hashchange', handleRoute)
    window.addEventListener('keydown', keys)
    window.addEventListener('beforeinstallprompt', prompt)
    return () => {
      window.removeEventListener('hashchange', handleRoute)
      window.removeEventListener('keydown', keys)
      window.removeEventListener('beforeinstallprompt', prompt)
    }
  }, [modal, route, p])
  useEffect(() => {
    setPartQuery('')
    document.querySelector('.tabbody')?.scrollTo(0, 0)
  }, [p, filtered])
  useEffect(() => {
    document.title =
      (inCatalog
        ? $t(p.name)
        : route.area === 'build'
          ? msgText('shell.pcBuilder')
          : route.area === 'community'
            ? msgText('community.board')
            : route.area === 'live'
              ? msgText('shell.livePreview')
              : inQueue
                ? msgText('shell.modelingQueue')
                : msgText('shell.workshop')) + ' · PartScope'
  }, [route.area, inQueue, p, locale])
  function select(item?: IndexedProduct, filter: string[] | null = null, part = -1, n = 0) {
    if (!item) {
      manage()
      return
    }
    if (!item.parts[part] || (item === p ? effectiveLayout : atlasProfile(item))?.blocked(part)) part = -1
    navigate({ area: 'catalog', id: item.id })
    setFiltered(filter)
    setActive([item, part, resolveSite(item, part, n)?.n || 0])
    setTab(0)
    writeModal('')
    setFull(false)
    const hash = catalogPath(item, part, n) + (item.id === p.id ? suffix : '')
    if (location.hash !== hash) history.pushState(null, '', hash)
    document.querySelector('.workspace')?.scrollTo(0, 0)
  }
  function setSelected(i: number, n = 0) {
    if (effectiveLayout?.blocked(i)) return
    setActive([p, i, resolveSite(p, i, n)?.n || 0])
    history.replaceState(null, '', catalogPath(p, i, n) + suffix)
  }
  function toggleFav(id: string) {
    const yes = favorite.includes(id)
    favs(yes ? favorite.filter((x) => x !== id) : [...favorite, id])
    notify(yes ? msgText('shell.removedFromFavorites') : msgText('shell.addedToFavorites'))
  }
  function toggleCompare(id: string) {
    if (compare.includes(id)) {
      setCompare(compare.filter((x) => x !== id))
      notify(msgText('shell.removedFromComparison'))
      return
    }
    if (compare.filter((q) => byId(q)?.type === byId(id)?.type).length >= 4) {
      notify(msgText('shell.compareUpToFourModelsRemoveOne'))
      return
    }
    setCompareType(byId(id)?.type ?? p.type)
    setCompare([...compare, id])
    notify(msgText('shell.addedToComparison'))
  }
  async function share() {
    const link = location.href.split('#')[0] + catalogPath(p, selected, siteIndex) + suffix
    try {
      await navigator.clipboard.writeText(link)
      notify(selected >= 0 ? msgText('shell.partLinkCopied') : msgText('shell.modelLinkCopied'))
    } catch {
      setModal('share')
    }
  }
  const visibility = usePartVisibility(p, selected, setSelected, effectiveLayout)
  const review = p.verification,
    def = profileFor(p)
  const chosen = compare.includes(p.id),
    saved = favorite.includes(p.id)
  const {
    ref: track,
    prev,
    next,
    page,
    overflow,
  } = usePager(p.id + '/' + list.map((row) => row.id).join(',') + '/' + route.area)
  const railRef = useRef<HTMLElement>(null)
  const catalogMemory = useRef(new Map<number, string>())
  useLayoutEffect(() => {
    if (!inCatalog || !p.id) return
    catalogMemory.current.set(p.type, p.id)
    if (!resolving) return followSelection(railRef.current)
  }, [p.id, inCatalog, revision, resolving])
  function showCategory(type: number) {
    if (type === p.type) {
      setModal('filter')
      return
    }
    const last = byId(catalogMemory.current.get(type))
    select(last?.type === type ? last : products.find((item) => item.type === type))
  }
  const install = async () => {
    if (canInstall) {
      await canInstall.prompt()
      setInstall(null)
      setModal('')
    } else setModal('install')
  }
  return (
    <div
      className={'app' + (studio ? ' unified' : '')}
      data-area={route.area}
      data-version={p._bundle?.version}
      data-product={p.id}
      data-revision={revision}
    >
      <header className="header">
        <button
          className="brand"
          aria-label="PartScope"
          onClick={() => (resolving ? switchTo('catalog') : select(products[0]))}
        >
          <img src={window.PS_ASSETS?.mark || './mark.svg'} alt="" />
          PartScope
        </button>
        <nav aria-label={msgText('shell.mainNavigation')} onKeyDown={browseButtons}>
          <button
            data-nav="catalog"
            aria-current={inCatalog ? 'page' : undefined}
            className={inCatalog ? 'active' : ''}
            onClick={() => switchTo('catalog')}
          >
            <Box />
            {msgText('shell.hardwareAtlas')}
          </button>
          <button
            data-nav="build"
            className={route.area === 'build' ? 'active' : ''}
            aria-current={route.area === 'build' ? 'page' : undefined}
            onClick={() => switchTo('build')}
          >
            <PcCase />
            {msgText('shell.pcBuilder')}
          </button>
          {studio ? (
            <>
              <button
                aria-current={route.area === 'live' ? 'page' : undefined}
                className={route.area === 'live' ? 'active' : ''}
                onClick={() => switchTo('live')}
              >
                <PanelsTopLeft />
                {msgText('shell.livePreview')}
              </button>
              <button
                aria-current={route.area === 'workshop' && !inQueue ? 'page' : undefined}
                className={route.area === 'workshop' && !inQueue ? 'active' : ''}
                onClick={() => switchTo('workshop')}
              >
                <Wrench />
                {msgText('shell.workshop')}
              </button>
              <button
                className={'queueNav' + (inQueue ? ' active' : '')}
                aria-current={inQueue ? 'page' : undefined}
                aria-label={msgText('shell.modelingQueue')}
                title={msgText('shell.modelingQueue')}
                onClick={() => switchTo('queue')}
              >
                <ListTodo />
                <span>
                  <span className="queuePrefix">{msgText('shell.auto')}</span>
                  {msgText('shell.queue')}
                </span>
              </button>
            </>
          ) : (
            <>
              <button onClick={() => setModal('compare')}>
                <Columns2 />
                {msgText('shell.compare')}
                {compare.length > 0 && <i>{compare.length}</i>}
              </button>
              <button onClick={() => setModal('favorites')}>
                <Heart />
                {msgText('shell.favorites')}
              </button>
              <button
                data-nav="community"
                className={route.area === 'community' ? 'active' : ''}
                onClick={() => switchTo('community')}
                aria-current={route.area === 'community' ? 'page' : undefined}
              >
                <UsersRound />
                {msgText('community.nav')}
              </button>
            </>
          )}
        </nav>
        <div className="rightHeader">
          {studio && inCatalog && (
            <>
              <IconBtn
                title={msgText('shell.compare')}
                className="dock-compare"
                onClick={() => setModal('compare')}
              >
                <Columns2 />
                {compare.length > 0 && <i>{compare.length}</i>}
              </IconBtn>
              <IconBtn title={msgText('shell.favorites')} onClick={() => setModal('favorites')}>
                <Heart />
              </IconBtn>
            </>
          )}
          {route.area === 'workshop' && !inQueue && (
            <span className="localName">{$t(byId(route.id)?.name || route.id)}</span>
          )}
          <button
            className="search"
            aria-label={msgText('shell.searchHardware')}
            aria-keyshortcuts="Control+k Meta+k /"
            title={msgText('shell.searchHardwareCtrlK')}
            onClick={() => setModal('search')}
          >
            <Search />
            <span>{msgText('shell.searchPartsOrSpecs')}</span>
            <kbd>Ctrl K</kbd>
          </button>
          <i className="divider" />
          {studio && (
            <button
              type="button"
              aria-label={msgText('shell.modelPackages')}
              title={msgText('shell.modelPackages')}
              className="packageNav"
              onClick={manage}
            >
              <Database />
              <span>{msgText('shell.packages')}</span>
            </button>
          )}
          <LanguageSwitch />
          <FeedbackButton className="feedbackNav" />
          <button
            className="communityNav"
            type="button"
            title={msgText('shell.openSourceCommunity')}
            aria-label={msgText('shell.openSourceCommunity')}
            onClick={() => setModal('open')}
          >
            <CodeXml />
            <span>{msgText('shell.openSource')}</span>
          </button>
          <IconBtn title={msgText('shell.tools')} onClick={() => setModal('apps')}>
            <LayoutGrid />
          </IconBtn>
          <IconBtn title={msgText('shell.installPartscope')} className="download" onClick={install}>
            <MonitorDown />
          </IconBtn>
          <IconBtn title={msgText('shell.more')} className="more" onClick={() => setModal('more')}>
            <Ellipsis />
          </IconBtn>
        </div>
      </header>
      {Live && visited.current.live && (
        <div className="localPane" hidden={route.area !== 'live'}>
          <ViewBoundary>
            <React.Suspense
              fallback={<div className="paneBusy">{msgText('shell.connectingToLivePreview')}</div>}
            >
              <Live
                projectRef={liveProject}
                trial={route.tab === 'trial'}
                active={route.area === 'live'}
                id={route.id}
              />
            </React.Suspense>
          </ViewBoundary>
        </div>
      )}
      {Workshop && visited.current.workshop && (
        <div className="localPane" hidden={route.area !== 'workshop'}>
          <ViewBoundary>
            <React.Suspense fallback={<div className="paneBusy">{msgText('shell.openingTheWorkshop')}</div>}>
              <Workshop
                products={products}
                revision={revision}
                active={route.area === 'workshop'}
                queueProject={queueProject}
              />
            </React.Suspense>
          </ViewBoundary>
        </div>
      )}
      {route.area === 'community' && (
        <ViewBoundary>
          <React.Suspense fallback={<div className="paneBusy">{msgText('community.loading')}</div>}>
            <Board path={route.id} />
          </React.Suspense>
        </ViewBoundary>
      )}
      {resolving && (inCatalog || route.area === 'build') && (
        <main className="catalogPending">{$t(catalogPending)}</main>
      )}
      {!resolving && route.area === 'build' && (
        <div className="builderPane">
          <ViewBoundary>
            <React.Suspense fallback={<div className="paneBusy">{msgText('shell.openingThePcBuilder')}</div>}>
              <Builder {...{ products, revision, route, notify }} />
            </React.Suspense>
          </ViewBoundary>
        </div>
      )}
      {!resolving &&
        !!products.length &&
        p.id &&
        visited.current.catalog &&
        route.area !== 'build' &&
        route.area !== 'community' && (
          <>
            <aside
              ref={railRef}
              onKeyDown={browseButtons}
              className="rail"
              aria-label={msgText('shell.categories')}
              inert={!inCatalog}
            >
              {cats.map(
                (c, i) =>
                  products.some((x) => x.type === i) && (
                    <button
                      key={c}
                      aria-pressed={i === p.type}
                      title={p.type === i ? msgText('phrases.filter', c) : $t(c)}
                      onClick={() => showCategory(i)}
                    >
                      <Category i={i} />
                      {$t(c)}
                    </button>
                  ),
              )}
              <IconBtn title={msgText('shell.help')} className="help" onClick={() => setModal('help')}>
                <CircleHelp />
              </IconBtn>
            </aside>
            <main className="workspace" inert={!inCatalog || !!route.die}>
              <ViewBoundary key={p.id + '@' + p._bundle?.version}>
                <Stage
                  caseLayout={caseLayout}
                  chooseProfile={chooseProfile}
                  chooseEdition={chooseEdition}
                  shellLayout={shellLayout}
                  chooseShell={chooseShell}
                  visibility={visibility}
                  plate={plate}
                  bayPicker={bayPicker}
                  pickedFinish={finish?.id}
                  changeFinish={selectFinish}
                  active={inCatalog && !resolving && !route.die}
                  {...{ p, full, setFull, selected, setSelected, siteIndex }}
                />
              </ViewBoundary>
              <ProductInfo
                caseLayout={caseLayout}
                chooseProfile={chooseProfile}
                chooseEdition={chooseEdition}
                shellLayout={shellLayout}
                visibility={visibility}
                finish={finish?.id}
                plate={plate}
                choosePlate={choosePlate}
                bayPicker={bayPicker}
                products={products}
                variants={p.family ? all.filter((x) => x.family === p.family) : []}
                {...{
                  select,
                  p,
                  selected,
                  setSelected,
                  tab,
                  setTab,
                  partQuery,
                  setPartQuery,
                  share,
                  review,
                  def,
                }}
              >
                {p.draft ? (
                  <div className="actions reviewActions">
                    <button className="primary" onClick={() => (location.hash = '#live/' + p.id)}>
                      {msgText('shell.backToLivePreview')}
                    </button>
                    <button
                      className="filter"
                      onClick={() => (location.hash = '#workshop/' + p.id + '/model')}
                    >
                      {msgText('shell.viewWorkOrder')}
                    </button>
                  </div>
                ) : (
                  <div className="actions">
                    <button
                      className="primary"
                      onClick={() =>
                        chosen ? (setCompareType(p.type), setModal('compare')) : toggleCompare(p.id)
                      }
                    >
                      {chosen ? <Check /> : <Plus />}
                      {chosen ? msgText('shell.viewComparison') : msgText('shell.compare2')}
                    </button>
                    <button
                      className="toBuild"
                      title={msgText('shell.addToBuild')}
                      onClick={() => {
                        previous.current.catalog = location.hash || '#' + p.id
                        location.hash = buildPath('add', p.id, finish?.id, caseLayout, shellLayout?.bare)
                      }}
                    >
                      <PcCase />
                      {msgText('shell.build')}
                    </button>
                    <IconBtn
                      title={
                        saved ? msgText('shell.removeFromFavorites') : msgText('shell.favoriteThisModel')
                      }
                      className={'save ' + (saved ? 'saved' : '')}
                      onClick={() => toggleFav(p.id)}
                    >
                      <Heart fill={saved ? 'currentColor' : 'none'} />
                    </IconBtn>
                  </div>
                )}
              </ProductInfo>
              <section className="shelf" aria-label={msgText('shell.switchModel')}>
                <div className="shelfHead">
                  <h2>
                    {$t(cats[p.type])}
                    {locale === 'zh-CN' ? msgText('shell.model') : ''} <small>{list.length}</small>
                  </h2>
                  <button
                    aria-label={msgText('shell.filterModels')}
                    title={msgText('shell.filterModels')}
                    className={'filter ' + (filtered ? 'lit' : '')}
                    onClick={() => setModal('filter')}
                  >
                    <SlidersHorizontal />
                    {msgText('shell.filter')}
                    {filtered ? msgText('shell.of') : $t('')}
                  </button>
                  {(p.drive || p.module) && (
                    <button className="filter atlasOpen" onClick={() => setModal('atlas')}>
                      <Network />
                      {msgText('shell.componentMap')}
                    </button>
                  )}
                  {filtered && (
                    <button className="link clear" onClick={() => setFiltered(null)}>
                      {msgText('shell.clear')}
                    </button>
                  )}
                  <button className="link all" onClick={() => setModal('catalog')}>
                    {msgText('shell.allModels')}
                    <ChevronRight />
                  </button>
                  {overflow && (
                    <div className="shelfNav" aria-label={msgText('shell.browseModels')}>
                      <IconBtn title={msgText('shell.scrollLeft')} disabled={!prev} onClick={() => page(-1)}>
                        <ChevronLeft />
                      </IconBtn>
                      <IconBtn title={msgText('shell.scrollRight')} disabled={!next} onClick={() => page(1)}>
                        <ChevronRight />
                      </IconBtn>
                    </div>
                  )}
                </div>
                <label className="shelfQuick">
                  <Search />
                  <input
                    type="search"
                    aria-label={msgText('phrases.searchThisCategory')}
                    placeholder={msgText('phrases.searchThisCategory')}
                    value={term}
                    onChange={(e) => searchShelf(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Escape') searchShelf('')
                      if (e.key === 'Enter' && list.length && !e.nativeEvent.isComposing)
                        select(list[0], filtered)
                    }}
                  />
                </label>
                {!list.length && term && wide && (
                  <div className="shelfAsk">
                    {!elsewhere ? (
                      <AskForModel query={term} category={$t(cats[p.type])} />
                    ) : elsewhere.type !== p.type ? (
                      <div className="psMissing">
                        <span>{msgText('shell.inOtherCategory', $t(cats[elsewhere.type] ?? ''))}</span>
                        <button type="button" className="askForModel" onClick={() => select(elsewhere)}>
                          {msgText('shell.openExisting', $t(elsewhere.name))}
                        </button>
                      </div>
                    ) : (
                      <b>{msgText('shell.noMatchingHardware')}</b>
                    )}
                    <button
                      className="shelfEmpty link"
                      onClick={() => {
                        searchShelf('')
                        setFiltered(null)
                      }}
                    >
                      {msgText('shell.clearSearchAndFilters')}
                    </button>
                  </div>
                )}
                <div className="track" ref={track} onKeyDown={browseButtons}>
                  {list.map((x) => (
                    <button
                      aria-pressed={p === x}
                      title={$t(x.name)}
                      key={x.id}
                      className={'product ' + (p === x ? 'chosen' : '')}
                      onClick={() => select(x, filtered)}
                    >
                      {/* Cache the entire active shelf while online, including its horizontal overflow. */}
                      <img src={asset(x)} loading="eager" decoding="async" alt="" />
                      <span>
                        <small>
                          {$t(x.brand)}
                          {$t(x.variant && ' · ' + x.variant)}
                        </small>
                        <b>{$t(x.name)}</b>
                      </span>
                    </button>
                  ))}
                </div>
                {wide && list.length > 0 && (
                  <div className="fbShelf">
                    <span>{msgText('shell.wantedPart')}</span>
                    <FeedbackButton entry={{ kind: 'request', query: term, category: $t(cats[p.type]) }}>
                      <Plus aria-hidden="true" />
                      {msgText('shell.requestPart')}
                    </FeedbackButton>
                  </div>
                )}
              </section>
            </main>
          </>
        )}
      {inCatalog && route.die && microscope(p) && (
        <ViewBoundary key={p.id + '/die'}>
          <React.Suspense fallback={<div className="paneBusy">{msgText('shell.openingChipView')}</div>}>
            <DieLens
              p={p}
              dieId={route.die}
              onDie={(id: string) => {
                history.replaceState(null, '', '#' + p.id + '/die/' + id)
                navigate(currentArea())
                setActive(fromHash())
              }}
              close={() => {
                history.replaceState(null, '', catalogPath(p, selected, siteIndex))
                navigate(currentArea())
                requestAnimationFrame(() =>
                  (
                    document.querySelector<HTMLElement>('.quickLens') ||
                    document.querySelector<HTMLElement>('.microEntry')
                  )?.focus({ preventScroll: true }),
                )
              }}
            />
          </React.Suspense>
        </ViewBoundary>
      )}
      {!!modal && (
        <Dialogs
          manage={studio ? manage : null}
          key={modal}
          mate={route.mate}
          {...{
            modal,
            setModal,
            p,
            select,
            toggleFav,
            favorite,
            toggleCompare,
            compare,
            compareType,
            setCompareType,
            notify,
            installApps,
            apps,
            install,
            asset,
          }}
        />
      )}
      {toast && (
        <div className="notice" role="status">
          {$t(toast)}
        </div>
      )}
    </div>
  )
}
