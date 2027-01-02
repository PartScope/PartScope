import type { PanelReport, Panel, DiskFocus, Choice } from './types.ts'
import type {
  HardwareProduct,
  HardwareRole,
  InstallIssue,
  Evaluation,
  BuildConfig,
} from '@partscope/fit/types'
import type { BuildRoute } from '../atlas/case-profile.ts'
import type { StudioSettings } from '@partscope/renderer/assembly/sync'
import { useLocale } from '@partscope/i18n/react'
import { Cable } from 'lucide-react'
import RouteGallery, { routeExample } from './RouteGallery.tsx'
import { $t, msgText } from '@partscope/i18n'
import { productFinish, finishDescription } from '@partscope/fit/finishes'
import { exportRotors } from '@partscope/fit/cooling-fans'
import { reviseCard, exportCards, exportGpus } from '@partscope/fit/expansion'
import {
  availableDriveSlot,
  reviseRack,
  rackReason,
  exportDrives,
  driveList,
  pinStorage,
  reviseDisk,
  diskLimit,
} from '@partscope/fit/storage'
import { useMemo, useState, useRef, useEffect } from 'react'
import {
  Check,
  ChevronDown,
  Share2,
  Undo2,
  Redo2,
  Download,
  Plus,
  SlidersHorizontal,
  AlertCircle,
  ChevronRight,
  ListChecks,
} from 'lucide-react'
import { roles, inventory, resolveConfig, availablePlans, exampleFor, title } from '@partscope/fit/inventory'
import { buildPath } from '../atlas/case-profile.ts'
import { hardwareIcons as icons } from './hardware-icons.ts'
import { changeCaseEdition } from '@partscope/fit/case-profiles'
import {
  caseCandidate,
  decode,
  encode,
  localKey,
  replace,
  evaluate,
  sanitize,
} from '@partscope/fit/selection'
import { selectedFans, exportFans, withFans } from '@partscope/fit/fan-bank'
import { fanChoices } from '@partscope/fit/case-fit'
import { gpuSelections } from './gpu-choice.ts'
import Selector, { Photo } from './Selector.tsx'
import Rig from './Rig.tsx'
import { restoreStudio, saveStudio, studioPreset } from '@partscope/renderer/assembly/sync'
import { browseButtons, revealControl } from '../../shared/navigation.ts'
import { routesFor } from './Routing.tsx'
import useWiringTrial from './useWiringTrial.ts'
import { createRouteProgress } from './route-progress.ts'
import './builder.css'
import './workspace.css'

import { partName, memoryPositions } from './types.ts'
import { useFeedbackTarget } from '../../shared/Feedback.tsx'
import { publicBuild } from './public-feedback.ts'
interface BuilderProps {
  products: HardwareProduct[]
  route: BuildRoute
  revision: number
  notify?: (text: string) => void
  trial?: boolean
}
interface PlanChoice {
  name: string
  label: string
  config: BuildConfig
  demo?: string
  caseSample?: boolean
}
function saved() {
  try {
    const raw = localStorage.getItem(localKey)
    if (raw) return sanitize(JSON.parse(raw))
  } catch {}
  return null
}
function download(result: Evaluation, config: BuildConfig, links: PanelReport | undefined) {
  const file = {
    application: 'PartScope',
    version: 1,
    link: location.origin + location.pathname + encode(config),
    configuration: config,
    items: [
      ...roles.flatMap((k) => {
        const p = result.rows[k]
        if (!p || k === 'drive' || k === 'second' || (result.fit.case && k === 'fan')) return []
        const card = k === 'gpu' ? result.fit.expansion.gpu : null
        return [
          {
            role: title[k],
            id: p.id,
            ...(card
              ? {
                  instance: 'gpu',
                  slot: card.socket?.id,
                  requested: card.slot,
                  connection: card.link,
                  note: card.reason,
                }
              : {}),
            ...finishDescription(p.product, config.finishes?.[k]),
            version: p.product?._bundle?.version,
            name: p.product?.name || p.name,
            brand: p.brand,
            spec: p.sub,
            quantity: k === 'memory' ? result.fit.count : k === 'fan' ? config.fanCount || 1 : 1,
            source: p.url,
            position:
              k === 'fan'
                ? result.fit.case?.fans.map((a) => a.label)
                : card?.socket?.id || card?.slot || undefined,
            geometry: p.product ? '图鉴实模' : '规格轮廓',
            installed:
              !card?.reason && !result.unplaced.has(k) && !(k === 'cooler' && result.fit.inspectClash),
          },
        ]
      }),
      ...exportDrives(result),
      ...exportGpus(result.fit).map((g) => ({
        ...g,
        installed: !g.note && !result.unplaced.has('gpu@' + g.instance),
      })),
      ...exportCards(result.fit),
      ...exportRotors(result),
      ...(result.fit.case ? exportFans(config, result) : []),
    ],
    storageLinks: result.fit.storage.budget,
    storageBanks: result.fit.storage.banks,
    gpuClearance: result.fit.case?.gpuClearance,
    gpuPsuGap: result.fit.case?.gpuPsuGap,
    riser: result.fit.case?.riser,
    rearDirect: result.fit.case?.rearDirect,
    caseEdition:
      result.v.chassis?.activeEdition &&
      (({ id, sku, label, dimensions }) => ({ id, sku, label, dimensions }))(result.v.chassis.activeEdition),
    caseProfile: result.v.chassis?.activeProfile && {
      id: result.v.chassis.activeProfile.id,
      label: result.v.chassis.activeProfile.label,
      layout: result.v.chassis.layout,
      source: result.v.chassis.activeProfile.url,
    },
    radiatorMounts: (['loop', 'gpuLoop'] as const).flatMap((k) => {
      const r = result.fit.case?.[k]
      const role = k === 'loop' ? 'cooler' : 'gpu'
      if (!r?.fixture?.ok) return []
      return [
        {
          role,
          installed: !result.unplaced.has(role),
          rail: r.id,
          flipped: r.flip,
          steps: r.steps,
          ...r.fixture,
        },
      ]
    }),
    memorySlots: result.fit.dimm,
    mechanicalOnly: !!result.fit.otherSlot,
    memoryBridge: result.fit.memoryBridge && {
      installed: !!result.fit.memoryBridge.active && !result.unplaced.has('memory'),
      pitch: result.fit.memoryBridge.pitch,
      slots: result.fit.memoryBridge.selected?.slots,
      offset: result.fit.memoryBridge.selected?.offset,
      height: result.fit.memoryBridge.height,
      removed: result.fit.memoryBridge.removed,
      estimated: result.fit.memoryBridge.estimated,
      reason: result.fit.memoryBridge.reason,
    },
    clearances: result.fit.case?.metrics,
    radiatorGap: result.fit.case?.radiatorGap,
    stockFanGaps: result.fit.case?.stockFanGaps,
    routing: links && {
      units: 'mm',
      bend: 'degrees / 10 mm',
      hoses: links.hoses,
      wires: links.wires,
      fanTurns: links.fanTurns,
      windows: links.windows,
      issues: links.routingIssues,
    },
    sideStudy: result.fit.case?.stack,
    extension: result.fit.extension,
    intersections: result.fit.intersections,
    fixedContact: result.fit.fixedContact,
    cooler: result.v.cooler && {
      turnDegrees: (result.fit.coolerTurn || 0) * 90,
      dimmHeight: result.fit.dimmHeight,
      backplateGap: result.fit.backplateGap,
      height: result.fit.air,
      ramClearance: result.fit.ramMargin,
      memoryDistances: result.fit.coolerMemory,
      module: result.fit.insert?.label,
      tower: result.v.cooler.frontFit && {
        position: result.v.cooler.frontFit.position,
        offset: result.v.cooler.frontFit.offset,
        singleFan: result.v.cooler.frontFit.single,
        raise: result.fit.raise,
      },
      radiator: result.fit.case?.loop && {
        label: result.fit.case.loop.label,
        flipped: result.fit.case.loop.flip,
        depth: result.v.cooler.radiator?.stackDepth,
        hoses: result.v.cooler.radiator?.hoses?.map((h) => h.length),
      },
      toPSU: result.fit.case?.coolerPsuGap,
      removeSideBracket: !!result.fit.case?.removeSideBracket,
      replacementClip: result.fit.case?.swapFan ? result.v.cooler.swapMount?.clip : undefined,
    },
    mounts: result.fit.case && {
      boardSlides: result.fit.case.boardSlides,
      screws: links?.screws,
      removedFans: result.fit.case.removedFans,
      removedTrays: result.v.chassis?.caseParts?.removed?.map((t) => t.label),
      hubOffset: result.v.chassis?.fanHub?.offset,
      psuMount: result.fit.case.powerMount?.id,
      psuLabel: result.fit.case.powerMount?.label,
      psuCenter: result.fit.case.psu?.center,
      rearMount: result.fit.case.rear?.id || 'default',
      gpuFeed: result.fit.case.gpuFeed,
      holeError: result.fit.case.error,
      trayPlaneGap: result.fit.case.trayGap,
      traySurface: result.fit.case.traySurface,
      ioOffset: result.fit.case.rearOffset,
      daughtercard: result.fit.extension && {
        name: result.fit.extension.name,
        installed: !result.fit.extension.omitted,
        uses: result.fit.extension.uses,
      },
      boardPsuGap: result.fit.case.boardPsuGap,
      nearestPart: result.fit.case.nearestPart,
      psuGap: result.fit.case.psuGap,
      cableGap: result.fit.case.cableGap,
    },
    missing: result.missing.map(partName),
    checks: result.issues.map(({ level, label, text, url }) => ({ level, label, text, url })),
    note: '仅供可视化试装。需核实 BIOS、内存 QVL、实物尺寸、线束及散热能力。',
  }
  const blob = new Blob([JSON.stringify(file, null, 2)], { type: 'application/json' })
  const anchor = document.createElement('a')
  anchor.download = 'PartScope-' + (config.board || 'parts') + '.json'
  anchor.href = URL.createObjectURL(blob)
  anchor.click()
  setTimeout(() => URL.revokeObjectURL(anchor.href), 2000)
}
function metricFree(value: number | null | undefined, unit = 'mm') {
  return value == null ? '—' : (value < 0 ? '超出 ' + -value : value) + ' ' + unit
}
function Summary({ result }: { result: Evaluation }) {
  const { fit, v } = result
  const gpuFree = fit.case?.metrics
    .filter((m) => m.key === 'gpu' && Number.isFinite(m.free))
    .map((m) => m.free)
  const margin = fit.case ? (gpuFree?.length ? Math.min(...gpuFree) : null) : fit.gpuMargin
  return (
    <footer className="fitMetrics">
      {(
        [
          [msgText('builder.memoryCapacity'), v.memory ? fit.count * v.memory.gb + ' GB' : '—'],
          [
            fit.case ? msgText('builder.minGpuClearance') : msgText('builder.gpuClearance'),
            metricFree(margin),
            margin != null && margin < 0,
          ],
          v.cooler?.radiator
            ? [
                msgText('builder.radiatorFans'),
                v.cooler.radiator.stackDepth + ' mm',
                result.unplaced.has('cooler'),
              ]
            : [
                msgText('builder.coolerClearance'),
                metricFree(fit.airMargin),
                fit.airMargin != null && fit.airMargin < 0,
              ],
          [
            msgText('builder.estimatedLoadPsu'),
            (fit.budget || '—') + ' / ' + (v.psu?.watts || '—') + ' W',
            fit.budget != null && !!v.psu && fit.budget > v.psu.watts,
          ],
        ] satisfies [string, string, boolean?][]
      ).map(([label, value, warn]) => (
        <div key={label} className={warn ? 'over' : ''}>
          <small>{$t(label)}</small>
          <b>{$t(value)}</b>
        </div>
      ))}
    </footer>
  )
}
export default function Builder(props: BuilderProps) {
  if (!props.trial && props.route.id === 'routes' && !props.route.tab)
    return <RouteGallery products={props.products} />
  return <Workbench {...props} />
}
function Workbench({ products, route, revision, notify = () => {}, trial = false }: BuilderProps) {
  const cableLanguage = useLocale()
  const routingLabel = msgText('builder.wiringPlans')
  const index = useMemo(() => inventory(products), [revision, products])
  const demo = useMemo(() => index.demos.find((d) => d.demo === route.tab), [index, route.tab])
  const example = useMemo(
    () =>
      route.id === 'routes'
        ? routeExample(index, route.tab)
        : route.id === 'case' && route.tab
          ? exampleFor(index, route.tab, route.finish, route.caseProfile, route.caseEdition)
          : route.id === 'demo' && demo
            ? sanitize(demo.config)
            : undefined,
    [index, route.id, route.tab, route.finish, route.caseProfile, route.caseEdition, demo],
  )
  const choices = useMemo<PlanChoice[]>(() => availablePlans(index), [index])
  const [selection, set] = useState<BuildConfig>(
    () =>
      example ||
      (route.id === 'list' && decode(route.tab)) ||
      saved() ||
      (route.id === 'add' || route.id === 'wiring' ? {} : choices[0]?.config || {}),
  )
  const config = useMemo(() => resolveConfig(index, selection), [index, selection])
  const [active, activate] = useState<HardwareRole>(example ? 'chassis' : 'board'),
    [check, setCheck] = useState<Panel>(route.id === 'wiring' ? 'routing' : false),
    [past, record] = useState<BuildConfig[]>([]),
    [mobile, pane] = useState(
      route.id === 'wiring' ? 'pick' : example || route.id === 'list' ? 'view' : 'list',
    )
  const [wide, setWide] = useState(false)
  const [future, replay] = useState<BuildConfig[]>([])
  const partsRef = useRef<HTMLDivElement>(null)
  const [studio, setStudio] = useState(restoreStudio)
  const [cameraOpen, setCameraOpen] = useState(false)
  const [stage, reportLights] = useState<PanelReport | null>(null)
  const routeProgress = useMemo(createRouteProgress, [])
  const wiring = useWiringTrial(config, stage, check === 'routing', commit)
  const { report, rigConfig } = wiring
  const lights = check === 'lighting'
  const openRoutes = () => {
    setWide(false)
    setCheck('routing')
    pane('pick')
  }
  const openLights = () => {
    setWide(false)
    setCheck('lighting')
    pane('view')
  }
  const adjust = (patch: StudioSettings) => {
    const next = studioPreset({ ...studio, ...patch })
    setStudio(next)
    if (!trial && !saveStudio(next)) notify('本次设置已在预览中生效，浏览器未保存灯光偏好')
  }
  useEffect(() => {
    if (!lights) return
    const close = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented) {
        setCheck(false)
        pane('view')
      }
    }
    window.addEventListener('keydown', close)
    return () => window.removeEventListener('keydown', close)
  }, [lights])
  const [shared, shareFlag] = useState(route.id === 'list' || !!example),
    received = useRef<BuildRoute | null>(null),
    exampleHash = useRef<string | undefined>(undefined)
  const memorySeats = report?.config?.board === config.board ? report?.memorySeats : undefined
  const assembly = useMemo(
    () => evaluate(index, config, memoryPositions(memorySeats)),
    [index, config, memorySeats],
  )
  const rigAssembly = useMemo(
    () => (rigConfig === config ? assembly : evaluate(index, rigConfig, memoryPositions(memorySeats))),
    [index, rigConfig, config, assembly, memorySeats],
  )
  const screws = report?.config === config && !report.waiting?.length ? report.screws : null
  const result = useMemo(() => {
    if (!screws?.checks?.length) return assembly
    const first =
      screws.checks.find((q) => q.basis === 'contact') ||
      screws.checks.reduce((a, b) => (a.overlap > b.overlap ? a : b))
    const contact = first.basis === 'contact',
      level = contact ? 'bad' : 'check'
    const intro = msgText('builder.screwReach', screws.length, screws.sheet, screws.reach)
    const text = contact
      ? msgText('builder.screwContact', first.hole, first.available)
      : first.basis === 'length'
        ? msgText('builder.screwLimit', first.tested)
        : msgText('builder.screwBoard', first.hole, first.available, first.overlap)
    const note: InstallIssue = {
      level,
      keys: ['psu', 'chassis'],
      label: contact
        ? msgText('builder.psuScrewTouchesAnInternalPart')
        : msgText('builder.verifyPsuMountingScrewDepth'),
      jump: 'psu',
      url: (first.basis && first.source) || assembly.v.chassis?.manual,
      text: intro + text,
    }
    return {
      ...assembly,
      issues: [note, ...assembly.issues],
      counts: { ...assembly.counts, [level]: assembly.counts[level] + 1 },
    }
  }, [assembly, screws, cableLanguage])
  const change = (next: BuildConfig) => commit(sanitize(next, config))
  function commit(clean: BuildConfig) {
    if (JSON.stringify(config) === JSON.stringify(clean)) return
    record((v) => [config, ...v].slice(0, 24))
    replay([])
    set(clean)
  }
  const [fanFocus, focusFan] = useState<{ id: string } | null>(null)
  const [diskFocus, focusDisk] = useState<DiskFocus | null>(null)
  const [gpuFocus, focusGpu] = useState<{ key: string } | null>(null)
  const choose = (item: Choice) => {
    const k = typeof item === 'string' ? { role: item } : item
    setWide(false)
    focusGpu(k.role === 'gpu' ? { key: ('key' in k && k.key) || 'gpu' } : null)
    focusDisk(
      k.role === 'second' && typeof item !== 'string' && item.role === 'second'
        ? { id: item.slot, rack: item.rack, seat: item.seat, card: item.card }
        : null,
    )
    focusFan(k.role === 'fan' && 'slot' in k && k.slot ? { id: k.slot } : null)
    activate(k.role)
    setCheck(false)
    pane('pick')
  }
  const audit = () => {
    setWide(false)
    setCheck(true)
    pane('pick')
  }
  useEffect(() => {
    if (received.current === route) return
    const { id, tab } = route
    if (id === 'wiring') openRoutes()
    else if (id === 'pick') {
      const role = roles.find((k) => k === tab)
      if (role) choose(role)
    } else if (id === 'add' && tab) {
      const row = index.lookup.get(tab)
      if (!row) return
      const option = productFinish(row.product, route.finish)
      const finish = option?.id !== row.product?.rig?.finishes?.default ? option?.id : undefined
      const k = row.role === 'drive' && config.drive ? 'second' : row.role
      if (k === 'aic') {
        change(reviseCard(config, null, { id: tab, ...(route.bare ? { bare: true } : {}) }))
        choose(k)
      } else if (k === 'bay') {
        const state = result.fit.storage,
          r = state.catalog.find((s) => s.id === tab)
        const open = state.positions.find((s) => s.group === 'chassis' && !rackReason(s, r, state.positions))
        change(reviseRack(pinStorage(config, state), null, { id: tab, slot: open?.id }))
        choose(k)
      } else if (k === 'second' && (row.role === 'second' || row.role === 'drive')) {
        if (driveList(config).length >= diskLimit) {
          choose(k)
          notify('已达当前清单容量，先移除一块硬盘')
          history.replaceState(null, '', '#build')
          return
        }
        const slot = availableDriveSlot(result.fit.storage, row.info)
        const next = reviseDisk(pinStorage(config, result.fit.storage), null, { id: tab, slot })
        change(next)
        choose({ role: 'second', slot: next.disks?.at(-1)?.key })
      } else if (row.role === 'fan' && result.fit.case && result.v.chassis) {
        const selected = selectedFans(config, result)
        const next = fanChoices(
          result.v.chassis,
          row.info,
          { ...result.v, fan: row.info },
          { ...config, fan: row.id },
        )
          .filter(
            (s) =>
              s.id !== 'cooler' &&
              (!('installed' in s) || !s.installed?.length) &&
              !selected.some((i) => i.slot === s.id),
          )
          .map((s) => withFans(config, [...selected, { id: tab, slot: s.id, finish }]))
          .find((c) => !evaluate(index, c).fit.fanSet?.some((u) => u.blocked))
        if (!next) {
          choose(k)
          notify('没有可直接使用的空位，请先选择要替换的安装位')
          history.replaceState(null, '', '#build')
          return
        }
        change(next)
        choose({ role: 'fan', slot: next.fans?.at(-1)?.slot })
      } else {
        const chosen =
          k === 'chassis'
            ? caseCandidate(index, config, tab, route.caseProfile).choice
            : config[k] === tab
              ? config
              : replace(config, k, tab, index)
        if (k === 'drive' && row.role === 'drive' && chosen !== config) {
          const slot = availableDriveSlot(result.fit.storage, row.info, 'system')
          if (slot) chosen.driveSlot = slot
        }
        if (row.role === 'chassis' && route.caseEdition && row.info.editions)
          change(changeCaseEdition(chosen, row.info, route.caseEdition))
        else if (option) change({ ...chosen, finishes: { ...chosen.finishes, [k]: finish } })
        else if (chosen !== config) change(chosen)
        choose(k)
      }
      notify('已加入' + title[k] + ' · ' + row.name)
      history.replaceState(null, '', '#build')
    } else if (id === 'case' || id === 'demo' || id === 'routes') {
      if (example) {
        exampleHash.current = location.hash
        set(example)
        shareFlag(true)
        record([])
        replay([])
        activate('chassis')
        setCheck(id === 'routes' ? 'routing' : false)
        pane('view')
      } else {
        history.replaceState(null, '', '#build')
        notify(id === 'demo' ? '整机方案缺少模型包，已保留清单' : '尚无可用的机箱安装基准，已保留清单')
      }
    } else if (id === 'list') {
      const value = decode(tab)
      if (value) {
        set(value)
        shareFlag(true)
        record([])
        replay([])
        setCheck(false)
        pane('view')
      } else {
        shareFlag(false)
        history.replaceState(null, '', '#build')
        notify('装机链接格式不正确，已保留本机清单')
      }
    }
    received.current = route
  }, [route, index])
  // A recipient can try alternatives and undo them before deciding to save.
  useEffect(() => {
    if (trial) return
    if (shared) {
      if (route.id === 'list' && decode(route.tab)) history.replaceState(null, '', encode(config))
      else if ((route.id === 'case' || route.id === 'demo' || route.id === 'routes') && example)
        history.replaceState(
          null,
          '',
          config === example && exampleHash.current ? exampleHash.current : encode(config),
        )
      return
    }
    try {
      localStorage.setItem(localKey, JSON.stringify(config))
    } catch {
      notify('当前浏览器未能保存清单，请导出备份')
    }
  }, [config, shared])
  function undo() {
    if (!past[0]) return
    replay([config, ...future])
    set(past[0])
    record(past.slice(1))
  }
  function redo() {
    if (!future[0]) return
    record([config, ...past])
    set(future[0])
    replay(future.slice(1))
  }
  useEffect(() => {
    function shortcut(e: KeyboardEvent) {
      if (e.key === 'Escape' && wide && !document.querySelector('dialog[open]')) {
        setWide(false)
        return
      }
      if (
        !(e.ctrlKey || e.metaKey) ||
        e.defaultPrevented ||
        e.altKey ||
        e.isComposing ||
        (e.target instanceof Element && e.target.closest('input,textarea,select,[contenteditable],dialog')) ||
        document.querySelector('dialog[open]')
      )
        return
      const key = e.key.toLowerCase()
      if (key !== 'z' && key !== 'y') return
      e.preventDefault()
      if (e.shiftKey || key === 'y') redo()
      else undo()
    }
    window.addEventListener('keydown', shortcut)
    return () => window.removeEventListener('keydown', shortcut)
  }, [config, past, future, wide])
  useEffect(() => {
    const strip = partsRef.current
    if (!check && strip?.clientHeight)
      revealControl(strip, strip.querySelector<HTMLElement>('[aria-pressed=true]'))
  }, [active, check, mobile])
  const { counts, rows, fit } = result
  const extensions = fit.storage.units.filter((d) => d.role === 'second')
  const diskCount = extensions.length
  const diskSummary =
    diskCount > 1 ? [...new Set(extensions.map((d) => d.row?.name || d.choice.id))].join(' · ') : null
  const graphics = gpuSelections(config, result)
  const gpuSummary =
    graphics.length > 1 ? [...new Set(graphics.map((g) => g.row?.name || g.id))].join(' · ') : null
  const extras = {
    gpu: graphics,
    aic: fit.expansion.cards,
    bay: fit.storage.adapters.filter((a) => a.spec?.row || !a.spec),
  }
  const collectionRoles = (['bay', 'aic'] as const).filter((k) => index.groups[k].length || extras[k].length)
  const fanRows = selectedFans(config, result)
  const fanCount = fanRows.length
  const failures = routesFor(report, config).filter((row) => !row.ok).length
  const review = [
    counts.check && '待核实 ' + counts.check,
    counts.warn && '联动 ' + counts.warn,
    failures && '管线 ' + failures,
  ].filter(Boolean)
  const extraCount = (k: HardwareRole) => (k === 'gpu' || k === 'aic' || k === 'bay' ? extras[k].length : 0)
  const installedRoles = [...roles, ...collectionRoles].filter((k) => rows[k] || extraCount(k))
  const quantity: Partial<Record<HardwareRole, number>> = {
    gpu: graphics.length,
    memory: fit.count,
    second: diskCount,
    fan: fanCount,
    bay: extras.bay.length,
    aic: extras.aic.length,
  }
  const installedCount = installedRoles.reduce((n, k) => n + (quantity[k] || 1), 0)
  const multi = fanCount > 1 && new Set(fanRows.map((x) => x.id)).size > 1
  const fanSummary = multi
    ? [...new Set(fanRows.map((x) => index.lookup.get(x.id)?.name || x.id))].join(' · ')
    : null
  // A shared list preserves the pose seen on screen even when its recipient
  // has a different library. The recipient still computes its own fit verdict.
  const snapshot =
    fit.coolerTurn != null
      ? { ...config, [result.v.cooler?.radiator ? 'pumpTurn' : 'coolerTurn']: fit.coolerTurn }
      : config
  useFeedbackTarget(trial ? null : () => publicBuild(snapshot, products))
  const share = async () => {
    const link = location.href.split('#')[0] + encode(snapshot)
    try {
      await navigator.clipboard.writeText(link)
      notify('已复制装机链接，包含选件和安装设置')
    } catch {
      window.prompt(msgText('builder.copyBuildLink'), link)
    }
  }
  const action = (id: string) => {
    if (!id) return
    if (id === 'routes') {
      location.hash = '#build/routes'
      return
    }
    const chosen = choices[+id]
    if (chosen?.demo) {
      if (location.hash === '#build/demo/' + chosen.demo) {
        change(chosen.config)
        shareFlag(true)
        activate('chassis')
        setCheck(false)
        pane('view')
      } else location.hash = '#build/demo/' + chosen.demo
      return
    }
    if (id !== 'blank' && chosen?.config?.chassis && chosen.caseSample) {
      const layout = chosen.config.caseProfile
      location.hash = buildPath(
        'case',
        chosen.config.chassis,
        chosen.config.finishes?.chassis,
        layout ? { active: { id: layout } } : undefined,
      )
      if (
        config !== chosen.config &&
        route.id === 'case' &&
        route.tab === chosen.config.chassis &&
        route.caseProfile === layout
      ) {
        change(chosen.config)
        shareFlag(true)
        activate('chassis')
        setCheck(false)
        pane('view')
      }
      return
    }
    if (id !== 'blank' && !chosen) return
    change(id === 'blank' ? {} : (chosen?.config ?? {}))
    activate('board')
    setCheck(false)
    pane('list')
  }
  return (
    <main className="fitApp" data-pane={mobile} data-expanded={wide} data-lighting={lights}>
      <div className="fitHead">
        <h1>{msgText('shell.pcBuilder')}</h1>
        {!trial && (
          <div className="fitPreset">
            <SlidersHorizontal />
            <span>{msgText('builder.builds')}</span>
            <ChevronDown />
            <select aria-label={msgText('builder.builds')} value="" onChange={(e) => action(e.target.value)}>
              <option value="" disabled>
                {msgText('builder.switchBuild')}
              </option>
              {choices.map((p, i) => (
                <option key={i} value={i}>
                  {p.demo ? msgText('builder.demoBuild') + ' ' : $t('')}
                  {$t(p.name)} · {$t(p.label)}
                </option>
              ))}
              <option value="routes">{msgText('builder.referenceBuilds')}</option>
              <option value="blank">{msgText('builder.newEmptyBuild')}</option>
            </select>
          </div>
        )}
        {!trial && import.meta.env.MODE !== 'studio' && (
          <button
            type="button"
            className="fitHeadBtn fitCableLab"
            onClick={openRoutes}
            aria-pressed={check === 'routing'}
            aria-label={routingLabel}
            title={routingLabel}
          >
            <Cable />
            <span>{routingLabel}</span>
          </button>
        )}
        <div className="fitHistory" aria-label={msgText('builder.editHistory')} role="group">
          <button
            className="fitHeadBtn"
            disabled={!past.length}
            title={msgText('builder.undoLastChangeCtrlZ')}
            aria-label={msgText('shell.undo')}
            aria-keyshortcuts="Control+z Meta+z"
            onClick={undo}
          >
            <Undo2 />
          </button>
          <button
            className="fitHeadBtn"
            disabled={!future.length}
            title={msgText('builder.redoCtrlShiftZ')}
            aria-label={msgText('builder.redo')}
            aria-keyshortcuts="Control+Shift+z Meta+Shift+z"
            onClick={redo}
          >
            <Redo2 />
          </button>
        </div>
        {trial ? (
          <span className="fitSave">{msgText('builder.previewBuildLocalListUnchanged')}</span>
        ) : (
          <>
            <div className="fitSave">
              {shared ? (
                <button
                  onClick={() => {
                    const before = saved()
                    if (before) {
                      record([before])
                      replay([])
                    }
                    history.replaceState(null, '', '#build')
                    shareFlag(false)
                    notify(msgText('builder.savedInThisBrowser'))
                  }}
                >
                  {msgText('builder.saveThisBuild')}
                </button>
              ) : (
                <span>
                  <Check />
                  {msgText('builder.autosavedLocally')}
                </span>
              )}
            </div>
            <button
              className="fitHeadBtn"
              onClick={() =>
                download(
                  result,
                  snapshot,
                  report?.config === config && !report.waiting?.length && !report.routing
                    ? report
                    : undefined,
                )
              }
              title={msgText('builder.export')}
            >
              <Download />
              <span>{msgText('builder.export')}</span>
            </button>
            <button className="fitShare" onClick={share} title={msgText('builder.copyBuildLink')}>
              <Share2 />
              <span>{msgText('builder.share')}</span>
            </button>
          </>
        )}
      </div>
      <nav className="fitSub" aria-label={msgText('builder.buildView')} onKeyDown={browseButtons}>
        <button
          aria-pressed={mobile === 'list'}
          onClick={() => {
            setCheck(false)
            pane('list')
          }}
        >
          {msgText('builder.parts')}
        </button>
        <button
          aria-pressed={mobile === 'view' && !lights}
          onClick={() => {
            setCheck(false)
            pane('view')
          }}
        >
          {msgText('builder.3dFit')}
        </button>
        <button aria-pressed={mobile === 'pick' && !check} onClick={() => choose(active)}>
          {msgText('builder.choose')}
        </button>
        <button aria-pressed={mobile === 'pick' && check === true} onClick={audit}>
          {msgText('builder.checks')} {$t(counts.bad || '')}
        </button>
        <button
          aria-label={msgText('builder.routing')}
          aria-pressed={check === 'routing'}
          onClick={openRoutes}
        >
          {msgText('builder.routing')}
          {!!failures && <i aria-hidden="true" />}
        </button>
        <button aria-pressed={lights} onClick={openLights}>
          {msgText('builder.lights')}
        </button>
      </nav>
      <aside className="fitList" aria-label={msgText('builder.buildList')}>
        <div className="fitListTop">
          <b>{msgText('builder.buildList')}</b>
          <span>
            {installedRoles.length} {msgText('builder.categories')} {$t(installedCount)}{' '}
            {msgText('builder.items')}
          </span>
        </div>
        <div className="fitParts" ref={partsRef} onKeyDown={browseButtons}>
          {[...roles, ...collectionRoles]
            .filter((k) => k !== 'support' || index.groups.support?.length || config.support)
            .map((k) => {
              const instance = k === 'gpu' || k === 'bay' || k === 'aic' ? extras[k][0] : undefined
              const selected = k === 'bay' || k === 'aic' ? undefined : config[k]
              const fitted = k === 'drive' || k === 'second' ? fit[k] : undefined
              const row =
                  rows[k] ||
                  (instance && 'row' in instance ? instance.row : undefined) ||
                  (k === 'bay' ? extras.bay[0]?.spec?.row : undefined),
                issue = result.issues.find((i) => i.level === 'bad' && i.keys.includes(k))
              const Icon = icons[k]
              return (
                <button
                  key={k}
                  title={$t(
                    issue?.label ||
                      (k === 'gpu' && gpuSummary) ||
                      (k === 'fan' && fanSummary) ||
                      (k === 'second' && diskSummary) ||
                      row?.name ||
                      title[k],
                  )}
                  data-component={k}
                  onClick={() => choose(k)}
                  aria-pressed={k === active && !check}
                  className={'fitRow ' + (row ? 'filled ' : '') + (issue?.level === 'bad' ? 'isProblem' : '')}
                >
                  <Photo row={row} Icon={Icon} />
                  <span className="fitMeta">
                    <small>
                      {k === 'fan' && fanCount === 1 && fit.case?.swapFan
                        ? msgText('builder.lowerCpuFan')
                        : $t(title[k])}
                      {(k === 'cooler' || k === 'gpu') && result.v[k]?.changedFans
                        ? ' ' + msgText('builder.customFans')
                        : $t('')}
                      {extraCount(k) ? ' × ' + extraCount(k) : ''}
                      {k === 'aic' && extras.aic.length === 1 && extras.aic[0]?.bare && (
                        <> · {msgText('builder.shellRemoved')}</>
                      )}
                      {row && k === 'board' && fit.extension?.omitted
                        ? ' ' + msgText('builder.riserNotInstalled')
                        : $t('')}
                      {$t(
                        row && k === 'memory'
                          ? ' × ' + fit.count
                          : k === 'fan' && fanCount
                            ? ' × ' + fanCount
                            : k === 'second' && diskCount
                              ? ' × ' + diskCount
                              : '',
                      )}
                      {k === 'second' && diskCount > 1
                        ? ' ' + msgText('phrases.assigned', extensions.filter((u) => u.position).length)
                        : fitted?.slot
                          ? $t(' · ' + fitted.slot.name)
                          : $t('')}
                    </small>
                    <strong
                      title={$t(
                        k === 'gpu' && gpuSummary
                          ? gpuSummary
                          : k === 'fan' && multi
                            ? (fanSummary ?? undefined)
                            : (k === 'second' && diskSummary) || undefined,
                      )}
                    >
                      {$t(
                        (k === 'second' &&
                          (diskSummary ||
                            (!diskCount && fit.storage.adapters.length
                              ? msgText('phrases.adapters', fit.storage.adapters.length)
                              : null))) ||
                          (k === 'gpu' && gpuSummary) ||
                          (k === 'fan' && fanSummary) ||
                          row?.name ||
                          (instance ? msgText('phrases.unloaded', instance.id) : null) ||
                          (selected
                            ? msgText('phrases.uninstalled', selected)
                            : result.missing.includes(k)
                              ? msgText('phrases.select', title[k])
                              : msgText('builder.optional')),
                      )}
                    </strong>
                  </span>
                  {issue?.level === 'bad' ? <AlertCircle /> : row ? <ChevronRight /> : <Plus />}
                </button>
              )
            })}
        </div>
        <button className={'fitCheckNow ' + (counts.bad ? 'problem' : '')} onClick={audit}>
          {counts.bad ? <AlertCircle /> : <ListChecks />}
          <span>
            {counts.bad
              ? msgText('phrases.conflicts', counts.bad)
              : fit.intersections?.length
                ? msgText('builder.reviewMeshIntersections')
                : msgText('builder.buildChecks')}
            <small>
              {$t(
                review.join(' · ') ||
                  (counts.bad ? msgText('builder.locateConflict') : msgText('builder.viewChecks')),
              )}
            </small>
          </span>
          <ChevronRight />
        </button>
      </aside>
      <section className="fitCenter">
        <Rig
          wide={wide}
          openRoutes={openRoutes}
          needsReport={check === true || check === 'routing'}
          onExpand={() => setWide((open) => !open)}
          key={studio.quality}
          result={rigAssembly}
          config={rigConfig}
          change={wiring.pending ? (next) => change({ ...config, coolerTurn: next.coolerTurn }) : change}
          {...{
            active,
            choose,
            studio,
            cameraOpen,
            setCameraOpen,
            adjust,
            openLights,
            lights,
            reportLights,
            routeProgress,
          }}
        />
        <Summary result={result} />
      </section>
      <Selector
        key={route.id === 'pick' ? 'pick-' + route.tab : 'default'}
        initialRecent={route.id === 'pick' && route.tab === active}
        {...{
          active,
          fanFocus,
          diskFocus,
          gpuFocus,
          index,
          result,
          config,
          check,
          setCheck,
          change,
          choose,
          icons,
          studio,
          report,
          openLights,
          adjust,
          wiring,
          routeProgress,
        }}
        openCamera={() => {
          setCheck(false)
          pane('view')
          setCameraOpen(true)
        }}
        edit={(patch) => change({ ...config, ...patch })}
      />
    </main>
  )
}
