import type { LedPick, LedPreset, TrayReport, StageStatus } from '@partscope/renderer/studio/types'
import type { PartVisibility } from './PartVisibility.tsx'
import type { IndexedProduct, DieInfo, ProductDetail } from '../../platform/products.ts'
import type { AtlasCase } from './case-profile.ts'
import type { AtlasShell } from './shell.ts'
import type { BayControl } from './BayPicker.tsx'
import type { AtlasState, ClassicView, ClassicPick } from '@partscope/renderer/classic-types'
import type { Emitter } from './EmitterMap.tsx'
import type { ContactSide } from './ContactFaces.tsx'
import type { BoardControls } from './Fabric.tsx'
import { isRecord } from '../../platform/products.ts'
import LensControl from '../../shared/LensControl.tsx'
import { lensDefaults } from '@partscope/renderer/lens'
import { $t, msgText } from '@partscope/i18n'
import { useLocale } from '@partscope/i18n/react'
import { modelJSON } from '@partscope/renderer/remote'
import './shell.css'
import { PackageOpen, Package } from 'lucide-react'
import { CaseEditionSelect, CaseProfileSelect } from './CaseProfile.tsx'
import FinishPicker from '../FinishPicker.tsx'
import { productFinish } from '@partscope/fit/finishes'
import { microscope, microscopePart } from '@partscope/renderer/microscopy'
import { browseButtons } from '../../shared/navigation.ts'
import React, { useState, useEffect, useRef } from 'react'
import {
  Aperture,
  ZoomIn,
  Box,
  Layers3,
  Maximize,
  Minimize,
  Plus,
  Minus,
  RotateCcw,
  Mouse,
  Orbit,
  Scan,
  ArrowLeft,
  ArrowRight,
  X,
  MousePointer2,
  Microscope,
  Microchip,
} from 'lucide-react'
import { CpuLayers, SpreadControl } from './CpuLayers.tsx'
import { stagedExplosion } from '@partscope/renderer/studio/motion-space'
import { EmitterMap } from './EmitterMap.tsx'
import { ContactFaces, contactGauge } from './ContactFaces.tsx'
import { PrintReview } from './PrintReview.tsx'
import PackageCompare from './PackageCompare.tsx'
import { atlas } from '@partscope/renderer/studio/rgb-atlas'
import { lampProfile } from '@partscope/renderer/studio/skillLight'
import { Grid3X3 } from 'lucide-react'
import { PixelEditor, usePixelScreen } from '../PixelDisplay.tsx'
import { RGBPanel } from './RGBPanel.tsx'
import { recall, remember } from '@partscope/renderer/studio/rgb-preset'
import { asset } from '../../platform/preview.ts'
import { SitePicker } from './SitePicker.tsx'
import { siteGroup, resolveSite } from '@partscope/renderer/chip-sites'
import { insertAt } from '@partscope/fit/cooling'
import { CoolingDock } from './CoolingDock.tsx'
import { storedCoolerModule, saveCoolerModule } from './cooler-module.ts'
import { FanControl } from './FanControl.tsx'
import { castingFor } from '@partscope/renderer/resources'
import { Footprints } from './Footprints.tsx'
import { Fabric, LaneDrawing, MapButton, RouteControl } from './Fabric.tsx'
import { profileFor, indexFor } from '@partscope/renderer/boards'
import { sessionFor, stateFor, accepts } from '@partscope/renderer/boards/board'
import { planForView } from '@partscope/renderer/boards/trace-layout'
import { powerStep } from '@partscope/renderer/power-path'
import { HiddenParts, PartEye } from './PartVisibility.tsx'
import { PowerPath } from './PowerPath.tsx'
import { Network as PowerIcon } from 'lucide-react'
const PowerAtlas = React.lazy(() => import('./power/PowerAtlas.tsx'))

interface StageProps {
  p: IndexedProduct
  selected: number
  setSelected: (i: number, n?: number) => void
  full?: boolean
  setFull?: (next: boolean) => void
  active?: boolean
  initialLabels?: boolean
  caseLayout?: AtlasCase | null
  chooseProfile?: (id: string) => void
  chooseEdition?: (id: string) => void
  shellLayout?: AtlasShell | null
  chooseShell?: (bare: boolean) => void
  pickedInsert?: string
  changeInsert?: (id: string) => void
  visibility?: PartVisibility
  siteIndex?: number
  onLens?: (id: string) => void
  pickedFinish?: string
  changeFinish?: (id: string) => void
  bayPicker?: BayControl | null
  plate?: string
}
interface PartView {
  product: string
  part: number
  mode?: string
  diagram?: boolean
  branch?: string
  vram?: string
  power?: string
  whole?: boolean
  socketMode?: string
}
type RenderSettings = Pick<AtlasState, 'ao' | 'gi' | 'rgb' | 'clay' | 'paper' | 'ev' | 'yaw' | 'recipe'>
type ViewerLoad = { source: IndexedProduct; entry?: IndexedProduct; error?: string }

export function IconBtn({
  title,
  children,
  className = '',
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { title: string }) {
  return (
    <button className={'icon ' + className} type="button" aria-label={$t(title)} title={$t(title)} {...props}>
      {children}
    </button>
  )
}
function DieScrub({
  drive,
  cut,
  onCut,
  deck = false,
}: {
  drive: NonNullable<IndexedProduct['drive']>
  cut: number
  onCut: (v: number) => void
  deck?: boolean
}) {
  if (deck) {
    const count = drive.decks ?? 0
    return (
      <div className="dieScrub deckScrub" role="group" aria-label={msgText('atlas.mediaLayer')}>
        <span>{msgText('atlas.arrayLayer')}</span>
        {[0, ...Array.from({ length: count }, (_, i) => i + 1)].map((v) => (
          <button
            key={v}
            aria-label={v ? msgText('phrases.layer', v) : msgText('atlas.allArrays')}
            aria-pressed={cut === v}
            onClick={() => onCut(v)}
          >
            {v || msgText('shell.all')}
          </button>
        ))}
      </div>
    )
  }
  const total = drive.dies ?? 0,
    value = cut || total
  const density = drive.bits && drive.bits >= 1024 ? drive.bits / 1024 + ' Tb' : drive.bits + ' Gb'
  return (
    <div className="dieScrub" data-dies={value}>
      <label>
        <span>
          {cut ? msgText('phrases.die', value) : msgText('phrases.dies2', total)}
          <small>{$t(drive.bits ? ' × ' + density : '')}</small>
        </span>
        <input
          type="range"
          min={1}
          max={total}
          value={value}
          aria-label={msgText('atlas.numberOfDiesShownFromTheSubstrate')}
          aria-valuetext={msgText('phrases.ofDies', value, total)}
          onChange={(e) => onCut(+e.target.value)}
        />
      </label>
      <button onClick={() => onCut(cut ? 0 : total)}>
        {cut ? msgText('atlas.fullyExpand') : msgText('atlas.removeLid')}
      </button>
    </div>
  )
}
export function Stage(props: StageProps) {
  const { p, active = true } = props
  const [load, receive] = useState<ViewerLoad | null>(null)
  const [retry, again] = useState(0)
  useEffect(() => {
    if (!active || !p.viewerUrl) {
      receive(null)
      return
    }
    const ctl = new AbortController()
    modelJSON(p.viewerUrl, ctl.signal)
      .then((d) => {
        if (!isRecord(d) || !isRecord(d.data) || d.data.id !== p.id)
          throw Error(msgText('atlas.partsDataDoesNotMatchTheSelected'))
        if (!ctl.signal.aborted) receive({ source: p, entry: { ...p, ...d } })
      })
      .catch((e: unknown) => {
        if (!ctl.signal.aborted) receive({ source: p, error: e instanceof Error ? e.message : String(e) })
      })
    return () => ctl.abort()
  }, [p, active, retry])
  const entry = p.viewerUrl ? (load?.source === p ? load.entry : undefined) : p
  if (!entry)
    return (
      <section className="stage">
        <div className="packageLoading" role="status">
          {load?.source === p && load.error ? (
            <span className="stageError">
              {$t(load.error)}
              <button
                onClick={() => {
                  receive(null)
                  again((n) => n + 1)
                }}
              >
                {msgText('shell.retry')}
              </button>
            </span>
          ) : (
            <span>{msgText('atlas.loadingParts')}</span>
          )}
        </div>
      </section>
    )
  return <BoundStage {...props} p={entry} />
}
function BoundStage({
  active = true,
  caseLayout,
  chooseProfile,
  chooseEdition,
  shellLayout,
  chooseShell,
  pickedInsert,
  changeInsert,
  visibility,
  p,
  selected: requested,
  setSelected,
  siteIndex = 0,
  full = false,
  setFull = () => {},
  initialLabels = true,
  onLens,
  pickedFinish,
  changeFinish,
  bayPicker,
  plate: metalwork,
}: StageProps) {
  const layout = caseLayout || shellLayout
  const selected = shellLayout?.blocked(requested) ? -1 : requested
  const [explode, setExplode] = useState(false),
    [labels, setLabels] = useState(initialLabels),
    [hover, setHover] = useState(-1)
  const [readingPower, readPower] = useState(false)
  const [attempt, reload] = useState(0)
  const [compatibility, setCompatibility] = useState<IndexedProduct | null>(null)
  const [cpuSpread, setCpuSpread] = useState(100)
  const [bare, setBare] = useState(false),
    [length, setLength] = useState(0)
  const [wireless, setWireless] = useState<{ part: number; mode: string } | null>(null)
  const [operation, setOperation] = useState<{ part: number; at: number } | null>(null)
  const [spinning, setSpinning] = useState(false)
  const [limit, setLimit] = useState<{ id: string; value: number } | null>(null)
  const [insert, chooseInsert] = useState<{ id: string; product: string } | null>(null)
  const [pace, changePace] = useState(1)
  const inserts = caseLayout ? caseLayout.inserts : p.data?.inserts
  const remembered = React.useMemo(() => storedCoolerModule(p, inserts), [p, inserts])
  const insertId = changeInsert ? pickedInsert : insert?.product === p.id ? insert.id : remembered
  const selectInsert =
    changeInsert ||
    ((id: string) => {
      chooseInsert({ id, product: p.id })
      saveCoolerModule(p, inserts, id)
    })
  const { current: installed, hidden: away } = insertAt(inserts, insertId, p.detail?.[selected]?.id)
  const hubs: NonNullable<IndexedProduct['data']>['rotors'] = p.data?.rotors
  const visibleRotor = (id: string) => !layout?.hidden.has(id) && !away.includes(id)
  const demo = hubs?.filter(
    (r) =>
      (!('module' in r) || !r.module || r.module === installed?.id) && (!layout || r.ids.some(visibleRotor)),
  )
  const shafts = demo?.flatMap((r) => r.ids) || p.spin
  const driven = layout || installed ? shafts?.filter(visibleRotor) : shafts
  const spin = layout || installed ? driven : p.spin
  const [storageBus, chooseBus] = useState('')
  const showBuses = p.drive?.hybrid && selected === p.buses
  const fan = p.selector || p.fan
  const steps = p.selector?.modes || p.fan?.modes || p.fan?.curve
  const fanLimit = limit?.id === p.id ? limit.value : (steps?.length || 1) - 1
  const changeLimit = (value: number) => {
    setLimit({ id: p.id, value })
    setSpinning(!!steps?.[value]?.[1])
  }
  const [side, setSide] = useState('normal')
  const [slice, setSlice] = useState<{ product: string; part?: number; value: number } | null>(null)
  const cartridge = !!p.fan && selected === 6
  const deck = !!p.drive?.decks && selected === p.deck
  const locale = useLocale()
  const lenses: DieInfo[] = microscope(p)?.dies || []
  const firstLens = lenses.find((d) => microscopePart(p, d) === selected) || lenses[0]
  const diagramLens = firstLens?.kind === 'architecture'
  const lensName = diagramLens ? msgText('atlas.architectureDiagram') : msgText('atlas.micrograph')
  const lensTitle = msgText(
    'phrases.andFunctionalRegions',
    firstLens?.relationship === 'comparison'
      ? msgText('atlas.sameGenerationReference2') + (locale === 'en' ? ' ' : '') + lensName
      : lensName,
  )
  const section = deck || (p.drive?.dies && selected === p.stack)
  const dieCut = section && slice?.product === p.id && slice?.part === selected ? slice.value : 0
  const rotating = p.type === 5 || (p.type === 2 && p.rotating !== false) || !!spin?.length
  const profile = profileFor(p),
    packed = !!p.assembly || profile?.engine === 'glb'
  const def = profile && 'hubs' in profile ? profile : undefined
  const [choices, choose] = useState<Record<string, string> | null>(null),
    [loads, setLoads] = useState(0)
  const [usbModes, configureUSB] = useState<string[] | null>(null)
  const [disabled, switchDevices] = useState<Record<string, boolean>>({})
  const [inspectMux, setInspectMux] = useState('')
  const [partView, setPartView] = useState<PartView | null>(null),
    [memoryMode, setMemoryMode] = useState(def?.memory.topologies[0]),
    [channel, setChannel] = useState('')
  const [menu, setMenu] = useState(false),
    [fallback, setFallback] = useState(false),
    [timer, setTimer] = useState(-1)
  const pixel = usePixelScreen(p.id, p.rig?.info?.pixelDisplay || p.chassis?.pixelDisplay)
  const rgbId = lampProfile(p.data, atlas) || p.assembly?.lighting?.profile || p.id
  const [ink, showInk] = useState(false),
    [sample, sampleFor] = useState('')
  const plates = p.data?.skill?.packages || []
  const partId = p.detail?.[selected]?.id
  const plate = (partId && plates.find((q) => q.parts.includes(partId))) || undefined
  useEffect(() => {
    sampleFor('')
    showInk(false)
  }, [p])
  useEffect(() => {
    if (sample && sample !== plate?.id) sampleFor('')
  }, [plate?.id, sample])
  const [stored, saveOk] = useState(true),
    [rgbUI, toggleRGB] = useState<boolean | 'matrix'>(false),
    [ident, highlight] = useState<LedPick | null>(null)
  const [lightPoint, locate] = useState<(Emitter & { product: string }) | null>(null)
  const [edgeFace, setEdgeFace] = useState<ContactSide>('front')
  const contactView = p.assembly?.areas?.[selected]?.id === 'interface' && contactGauge(p.assembly)
  const [lamp, setLamp] = useState(() => recall(rgbId))
  const lighting = lamp?.id === rgbId ? lamp : recall(rgbId)
  const reframeDesk = React.useCallback(() => viewer.current?.schedule(), [])
  const closeRGB = () => {
    toggleRGB(false)
    highlight(null)
  }
  const setLighting = (v: LedPreset) => {
    setLamp(v)
    saveOk(remember(v))
  }
  const [lightUI, showLight] = useState(false),
    [fx, setFx] = useState<RenderSettings>({
      ao: true,
      gi: true,
      rgb: true,
      clay: false,
      paper: false,
      ev: 0,
      yaw: 0,
    })
  const [readiness, ready] = useState('loading'),
    [fail, warning] = useState(''),
    [hole, setHole] = useState(0)
  const modelLabel = msgText('phrases.interactiveModelOfArrowKeysRotateAnd2', p.name)
  useEffect(() => {
    if (readiness === 'ready')
      root.current?.querySelector('.packageHost canvas')?.setAttribute('aria-label', modelLabel)
  }, [locale, readiness, modelLabel])
  const root = useRef<HTMLElement>(null),
    viewer = useRef<ClassicView | null>(null),
    pickRef = useRef<ClassicPick | null>(null)
  const lensDefault = packed ? lensDefaults.studio : lensDefaults.atlas
  const state = useRef<AtlasState>({
    ...fx,
    focal: lensDefault,
    explode,
    selected,
    labels,
    side,
    hole,
    length,
    groupMode: '',
    joint: 0,
    insertHidden: [],
    bayAttempt: 0,
    socketMode: '',
    tracking: '',
    screen: '',
  })
  const model = state.current
  const [focal, changeFocal] = useState<number>()
  model.focal = focal ?? lensDefault
  model.hiddenParts = visibility?.hidden
  const [bayStatus, setBayStatus] = useState<TrayReport | null>(null)
  const [bayAttempt, retryBay] = useState(0)
  // A socket can be chosen before this card's viewer metadata arrives.
  const lastFocus = useRef(bayPicker?.card ? 0 : (bayPicker?.viewRevision ?? bayPicker?.focusRevision ?? 0))
  model.bayDrives = React.useMemo(
    () =>
      bayPicker?.units.map(({ key, tray, row }) => {
        const product = row.product
        const src = row.id + '@' + (product?._bundle?.version || 'spec')
        return {
          key,
          src,
          seat: tray,
          info: row.info,
          product: product && {
            id: product.id,
            type: product.type,
            viewerUrl: product.viewerUrl,
            modelUrl: product.modelUrl,
            fitUrl: product.fitUrl,
            assemblyUrl: product.assemblyUrl,
            assembly: product.assembly,
            rig: product.rig,
          },
        }
      }),
    [bayPicker?.units, bayAttempt],
  )
  model.plate = metalwork
  model.caseProfile = caseLayout?.active.id
  model.caseEdition = caseLayout?.edition?.id
  model.shellHidden = shellLayout?.bare ? shellLayout.hidden : undefined
  model.bayAttempt = bayAttempt
  model.cardBays = bayPicker?.card
  model.trayBank = bayPicker?.seats.map((s) => s.tray)
  model.activeTray = bayPicker?.active
  const [sampleFinish, chooseSurface] = useState<string>()
  model.finish = productFinish(p, caseLayout?.edition?.finish ?? (changeFinish ? pickedFinish : sampleFinish))
  const cpuDies =
    p.type === 1 && p.scene
      ? p.detail?.flatMap((d, index) =>
          d.kind === 'die' ? [{ id: d.id, label: d.label || d.title || d.id, index }] : [],
        )
      : undefined
  const hasDies = !!cpuDies?.length
  const staged = React.useMemo(() => stagedExplosion(p.data), [p.data?.components])
  model.labels = labels
  model.cpuSpread =
    ((hasDies && side === 'explode') || (staged && explode)) && selected < 0 ? cpuSpread / 100 : undefined
  model.sample = sample === plate?.id ? sample : null
  const cluster = siteGroup(p, selected)
  const site = resolveSite(p, selected, siteIndex)
  model.site = site
  model.dieCut = deck ? 0 : dieCut
  model.deckCut = deck ? dieCut : 0
  model.branch = showBuses ? storageBus : ''
  model.bearingLift = cartridge && slice?.product === p.id ? slice.value : 0
  model.recipe = fx.recipe ?? def?.lighting?.initial ?? (packed ? 'gold' : undefined)
  const item = def?.parts[selected]
  const single = def?.drives.find((c) => c.part === item?.id)
  const groupMode = item?.group || ''
  const kind = item?.trace || ''
  const activeView = partView?.product === p.id && partView.part === selected ? partView : null
  const electrical =
    !fallback && activeView?.power ? powerStep(p.power, activeView.power, activeView.whole) : null
  model.power = electrical
  const socket = item && p.data?.skill?.boardPoses?.sockets?.[item.id]
  model.socketMode = (socket && activeView?.socketMode) || ''
  const vram =
    selected >= 0
      ? p.partSets?.find(
          (s) => ['micron-d8bzf', 'gddr7-fbga266'].includes(s.stock || '') && s.indices.includes(selected),
        )
      : undefined
  const kpa = vram?.stock === 'micron-d8bzf'
  const core = p.kind === 'gpu' && selected >= 0 && selected === p.targets?.core
  model.vramMode = ((core || vram) && activeView?.vram) || ''
  const setVram = (v?: string) =>
    v === model.vramMode ? doIt('focus') : setPartView({ product: p.id, part: selected, vram: v })
  // Only the explicit map button opens the diagram. The existing camera and
  // selected part stay mounted behind it, regardless of platform changes.
  const directTrace =
    !!kind &&
    !item?.bank &&
    (['cpu', 'pch', 'm2all', 'ram', 'sata', 'pcie', 'peg', 'peg2', 'lower', 'lower2', 'slim'].includes(
      kind,
    ) ||
      def?.routes?.slim?.includes(kind))
  const screen = fallback || !item ? '' : activeView?.mode || (directTrace ? 'tracks' : 'macro')
  const diagram = !!activeView?.diagram && !fallback,
    tracking = screen === 'tracks'
  const show = (
    mode: string,
    diagram = false,
    part = selected,
    branch = part === selected ? activeView?.branch : '',
  ) => setPartView({ product: p.id, part, mode, diagram, branch })
  const ports = def?.usb ?? []
  const usb =
    usbModes ?? ports.map((id) => (item && ports.includes(item.id) && id !== item.id ? 'off' : 'data'))
  const session = def
    ? sessionFor(def, { values: choices || def.auto?.[kind], disabled, usb, memoryMode, channel, loads })
    : null
  const update = (k: string, v: string) => {
    if (session) choose(stateFor(session.def, { ...session.values, [k]: v }, k).when)
  }
  const autoExplode = !!groupMode && !single
  const naked = !!def && bare && !groupMode && !explode && (selected < 0 || item?.view === 'under')
  Object.assign(model, fx, {
    selected,
    groupMode,
    bare: naked,
    explode: autoExplode || (!item && explode),
    length: single && !accepts(single, length) ? 0 : length,
  })
  const emitters = p.assembly?.lighting
  const diodeView =
    emitters &&
    emitters.surfaces.some((s) => s.kind === 'led' && s.part === p.assembly?.areas[selected]?.part)
  model.edgeFace = contactView ? edgeFace : null
  model.lightPoint = diodeView && lightPoint?.product === p.id ? lightPoint.part : null
  model.lighting = lighting
  model.identify = ident
  if (lighting) model.rgb = lighting.power
  model.tracking = tracking ? kind : ''
  model.screen = screen
  model.pixelScreen = pixel ? { spec: pixel.spec, program: pixel.program } : null
  model.side = side
  model.hole = hole
  model.diagram = diagram || readingPower
  model.uncovered = !!electrical || (!!p.type && side === 'inside' && selected === -1 && !explode)
  const inspectFans = !!(p.rotorViews?.includes(selected) || (partId && spin?.includes(partId)))
  // Park non-selected hardware even when it is shared across all case layouts.
  model.inserts = installed?.ids
  const stock = caseLayout && inserts?.options.find((o) => o.id === inserts.default)
  model.caseInsert =
    stock && installed && installed.id !== stock.id ? { stock: stock.ids, chosen: installed.ids } : null
  model.insertHidden = away
  model.insertId = installed?.id
  model.fanLimit = fanLimit
  model.spinRatio = steps?.[fanLimit] && fan ? steps[fanLimit][1] / fan.operating : hubs ? pace : 1
  model.spinning =
    rotating && spinning && model.spinRatio > 0 && !model.uncovered && (selected === -1 || inspectFans)
  if (p.type !== 0 && selected >= 0) model.explode = false
  const impellers = screen === 'macro' && item && def?.shots?.[item.id]?.main?.rotors
  model.rotors =
    model.spinning && spin && side !== 'explode'
      ? driven
      : spinning && impellers && !diagram
        ? impellers
        : null
  const travel = p.selector?.travel[fanLimit]
  model.selector = p.selector && travel !== undefined ? { [p.selector.selector]: [travel, 0, 0] } : undefined
  const linkage = screen === 'macro' && item && def?.shots?.[item.id]?.main?.linkage
  model.joint = linkage && operation?.part === selected ? operation.at : 0
  const wifiDetail = screen === 'macro' && item && ['wifiCard', 'wifiSlot'].includes(item.kind || '')
  model.wifiView = wifiDetail
    ? wireless?.part === selected
      ? wireless.mode
      : item.kind === 'wifiSlot'
        ? 'out'
        : 'open'
    : ''
  model.plan = tracking && session ? planForView(session, kind, model.length, activeView?.branch) : null
  model.mux = model.plan?.gates.find((g) => g.id === inspectMux && g.part && !g.muted) || null
  const inspect = (id: string) => setInspectMux(model.mux?.id === id ? '' : id)
  if (tracking) model.explode = !!(groupMode && !single && !model.mux)
  const doIt = (id: string) => viewer.current?.action(id)
  const pick = (i: number, slot?: string, n = 0) => {
    if (layout?.blocked(i)) return
    setSelected(i, n)
    if (i >= 0) setLabels(true)
    setPartView(null)
    setHole(0)
    setSide('normal')
    setChannel(slot || '')
  }
  const selectPower = (id: string, whole = false) => {
    setSpinning(false)
    setExplode(false)
    setMenu(false)
    showLight(false)
    closeRGB()
    setPartView({ product: p.id, part: selected, power: id, whole })
  }
  const powerId = p.power?.nodes.find((q) => partId && q.parts.includes(partId))?.id || p.power?.nodes[0]?.id
  const endPower = () => setPartView(null)
  const openPower = () => {
    setMenu(false)
    showLight(false)
    setSpinning(false)
    readPower(true)
  }
  pickRef.current = pick
  useEffect(() => {
    if (!bayPicker || selected < 0) return
    const id = p.detail?.[selected]?.id
    if (
      id &&
      id !== bayPicker.active &&
      bayPicker.seats.some((s) => s.key === id || s.tray.members?.includes(id))
    )
      bayPicker.focus(id)
  }, [p, selected])
  const open = () => {
    show(screen, true)
    setMenu(false)
    showLight(false)
  }
  const closeMap = () => {
    show(screen)
    requestAnimationFrame(() =>
      root.current?.querySelector<HTMLElement>('.mapBtn')?.focus({ preventScroll: true }),
    )
  }
  const goTo = (i: number, mode: string, slot?: string, key?: string) => {
    if (!session) return
    choose(session.values)
    if (i !== selected) pick(i, slot)
    else if (slot) setChannel(slot)
    setInspectMux('')
    show(mode, false, i, key)
  }
  const controls: BoardControls | null = session
    ? {
        kind,
        selected,
        session,
        inspect,
        mux: model.mux,
        switchDevice: (k) => switchDevices({ ...disabled, [k]: !disabled[k] }),
        update,
        setLoads,
        configureUSB,
        full,
        setFull,
        open,
        select: (i: number) => {
          choose(session.values)
          pick(i)
        },
        activeLink:
          model.plan?.selectedLink || (model.plan?.branch?.value === 'slim' || kind === 'slim' ? 'slim' : ''),
        branch: (key: string) => {
          setInspectMux('')
          show('tracks', false, selected, key)
        },
        follow: (i: number, key: string) =>
          goTo(
            i,
            'tracks',
            key === 'a' ? 'A' : key === 'b' ? 'B' : '',
            session.def.hubs.some((h) => h.key === key) ? '' : key,
          ),
        locate: (i: number) => goTo(i, 'macro'),
        macro: () => show('macro'),
        close: () => pick(-1),
        trace: () => show('tracks'),
      }
    : null
  useEffect(() => {
    if (!active) {
      ready('loading')
      return
    }
    setHover(-1)
    setTimer(-1)
    setMenu(false)
    if (model.productId !== p.id) {
      model.productId = p.id
      setBare(false)
      setExplode(false)
      setSpinning(false)
      setLimit(null)
      changePace(1)
      chooseInsert(null)
      setSide('normal')
    }
    if (model.type !== p.type) {
      model.transform = null
      model.type = p.type
    }
    const choosePart: ClassicPick = (...args) => pickRef.current?.(...args)
    const ctl = new AbortController()
    const { signal } = ctl
    ready('loading')
    warning('')
    setFallback(false)
    let v: ClassicView | null = null
    const threadFallback =
      compatibility === p
        ? undefined
        : () => {
            if (!signal.aborted) setCompatibility(p)
          }
    async function initialize() {
      const host = root.current
      if (!host) return
      if (packed) {
        const [{ mountPackage }, loaded] = await Promise.all([
          import('@partscope/renderer/boards/package-view'),
          p.assembly && !p.scene
            ? import('./assembly-catalog.ts').then((m) => m.readAssembly(p, signal, 'model'))
            : null,
        ])
        if (signal.aborted) return
        const item =
          loaded && p.assembly
            ? {
                ...p,
                modelUrl: loaded.print?.url || p.modelUrl,
                data: {
                  id: p.id,
                  hash: loaded.print?.model || p.assembly.hash,
                  dimensions: p.assembly,
                  print: loaded.print,
                  lighting: loaded.lighting,
                  spin: p.spin,
                  finishes: loaded.finishes,
                  components: loaded.components,
                },
              }
            : p
        v = mountPackage(
          host,
          item,
          model,
          choosePart,
          setHover,
          (o: StageStatus) => {
            if (signal.aborted) return
            const status = o.trayStatus
            if (status) setBayStatus((old) => (old && old.serial === status.serial ? old : status))
            if (o.error) {
              warning(o.error)
              setFallback(true)
            }
            ready(o.progress === 'ready' ? 'ready' : 'loading')
          },
          threadFallback,
        )
      } else {
        const firstFrame = () => {
          if (!signal.aborted) ready('ready')
        }
        const preview = threadFallback && (await import('@partscope/renderer/studio/preview-host'))
        if (signal.aborted) return
        if (threadFallback && preview?.canIsolate()) {
          v = preview.isolatedView(
            host,
            p,
            model,
            choosePart,
            setHover,
            firstFrame,
            threadFallback,
            (groups: number[][]) => {
              if (!signal.aborted) visibility?.bind(groups)
            },
          )
        } else {
          const [{ mountView }, kit, casting] = await Promise.all([
            import('@partscope/renderer/viewer'),
            p.type ? import('@partscope/renderer/recipes') : null,
            castingFor(p, signal),
          ])
          if (signal.aborted) return
          v = kit && mountView(host, p, model, choosePart, setHover, kit, casting, firstFrame)
        }
      }
      if (v?.visibilityGroups) visibility?.bind(v.visibilityGroups)
      setFallback(!v)
      viewer.current = v
    }
    initialize().catch((e: unknown) => {
      if (signal.aborted) return
      warning(e instanceof Error ? e.message : String(e))
      setFallback(true)
      console.error('PartScope model', e)
    })
    return () => {
      ctl.abort()
      viewer.current = null
      v?.destroy()
    }
  }, [p, active, compatibility, attempt])
  useEffect(() => {
    const request = bayPicker?.viewRevision ?? bayPicker?.focusRevision
    if (!bayPicker || !request || request === lastFocus.current) return
    lastFocus.current = request
    if (bayPicker.viewRequest === 'trays') {
      if (selected >= 0 || side !== 'trays') view('trays')
      return
    }
    const index = p.detail?.findIndex((part) => part.id === bayPicker.activeTray?.id)
    if (index !== undefined && index >= 0 && selected !== index) pick(index)
  }, [bayPicker?.viewRevision, bayPicker?.focusRevision, p])
  useEffect(() => {
    viewer.current?.refreshOptics?.(p.optics)
  }, [p, p.optics, active])
  useEffect(() => {
    viewer.current?.schedule()
  }, [
    explode,
    selected,
    siteIndex,
    labels,
    full,
    fx,
    bare,
    length,
    partView,
    choices,
    memoryMode,
    channel,
    usbModes,
    loads,
    disabled,
    wireless,
    spinning,
    side,
    hole,
    inspectMux,
    operation,
    fanLimit,
    lamp,
    ident,
    rgbUI,
    pixel?.program,
    lightPoint,
    model.edgeFace,
    model.sample,
    cpuSpread,
    readingPower,
    model.insertId,
    pace,
    model.finish?.id,
  ])
  useEffect(() => {
    viewer.current?.schedule()
  }, [
    model.focal,
    dieCut,
    model.bearingLift,
    model.branch,
    model.bayDrives,
    model.caseProfile,
    model.caseEdition,
    shellLayout?.bare,
    metalwork,
    model.hiddenParts,
  ])
  useEffect(() => {
    chooseBus('')
  }, [p, selected])
  useEffect(() => {
    if (!section && !cartridge) setSlice(null)
  }, [section, cartridge])
  useEffect(() => {
    setPartView((v) => (v?.product === p.id && v.part === selected ? v : null))
    setEdgeFace('front')
    setWireless(null)
    setOperation(null)
    locate(null)
    highlight(null)
    if (packed) setSpinning(false)
    setHole(0)
    setInspectMux('')
    setLength(0)
    if (kind !== 'ram') setChannel('')
    if (item && def?.usb?.includes(item.id)) configureUSB(null)
    if (selected >= 0) setLabels(true)
  }, [p, selected])
  useEffect(() => {
    const h = setTimeout(() => setTimer(hover), hover < 0 ? 0 : 350)
    return () => clearTimeout(h)
  }, [hover])
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (
        e.key === 'Escape' &&
        !document.querySelector('dialog[open]') &&
        root.current?.getClientRects().length &&
        !root.current.closest('[inert]')
      ) {
        if (diagram) closeMap()
        else if (electrical) endPower()
        else if (rgbUI) closeRGB()
        else if (model.mux) setInspectMux('')
        else if (lightUI) showLight(false)
        else if (menu) setMenu(false)
        else if (selected !== -1) pick(-1)
        else setFull(false)
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [menu, selected, lightUI, rgbUI, diagram, screen, !!electrical, model.mux?.id])
  useEffect(() => {
    if (layout && !rotating) setSpinning(false)
  }, [model.caseProfile, model.caseEdition, shellLayout?.bare, rotating])
  const focusedInsert = caseLayout && partId && installed?.ids.includes(partId) ? installed.id : null
  useEffect(() => {
    if (focusedInsert) selectInsert(focusedInsert)
  }, [p.id, focusedInsert])
  useEffect(() => {
    setHover(-1)
    setTimer(-1)
  }, [model.caseProfile, model.caseEdition, model.caseInsert?.chosen, model.insertId, shellLayout?.bare])
  const step = (delta: number) =>
    visibility?.step(selected, delta) ??
    layout?.step(selected, delta) ??
    (selected + p.parts.length + delta) % p.parts.length
  const current = electrical
    ? -1
    : selected >= 0
      ? selected
      : labels && !layout?.blocked(timer) && !visibility?.isHidden(timer)
        ? timer
        : -1
  const detail: ProductDetail | undefined = def?.parts[current] || p.detail?.[current]
  const peerSet = p.partSets?.find((s) => s.root === selected || s.indices.includes(selected))
  const banks = peerSet?.banks
  const faces = banks && p.partSets?.filter((s) => s.banks && s.stock === peerSet.stock)
  const frontOnly = p.assembly?.coverage === 'front-envelope'
  const envelope = !!(frontOnly || p.assembly?.exterior || p.drive?.inferred)
  const mode = electrical
    ? 'power'
    : p.type !== 0
      ? selected >= 0
        ? 'detail'
        : side
      : item?.view === 'rear'
        ? 'io'
        : item?.view === 'back'
          ? 'back'
          : model.explode
            ? 'explode'
            : naked || item?.view === 'under'
              ? 'bare'
              : 'normal'
  const view = (k: string) => {
    if ((frontOnly && k === 'back') || (envelope && ['inside', 'explode'].includes(k))) return
    setHover(-1)
    setTimer(-1)
    setMenu(false)
    if (p.type !== 0) {
      if (k === 'explode') setCpuSpread(100)
      pick(-1)
      setSide(k)
      setExplode(k === 'explode')
      if (k === 'inside' || k === 'trays') setSpinning(false)
      doIt(k === 'back' || (k === 'inside' && p.insideBack) ? 'back' : 'reset')
      return
    }
    if (staged && k === 'explode') setCpuSpread(100)
    setBare(k === 'bare')
    setExplode(k === 'explode')
    if (def && ['back', 'io', 'ioBack'].includes(k)) pick(indexFor(def, k))
    else {
      pick(-1)
      setSide(k)
      doIt(k === 'front' ? 'front' : 'reset')
    }
  }
  const markerName = (n: string, i: number) => {
    if (bayPicker && mode === 'trays') {
      const id = p.detail?.[i]?.id,
        seat = bayPicker.seats.find((s) => s.key === id)
      if (seat) {
        const row = bayPicker.units.find((u) => u.key === id)?.row
        return (
          (bayPicker.card ? seat.key.toUpperCase() : seat.index + 1) +
          ' · ' +
          (row
            ? (row.name.split(' · ')[0] ?? row.name).replace(/\s+[\d.]+\s*(TB|GB)(?:\s+E[13]\.S)?$/i, '')
            : msgText('builder.empty'))
        )
      }
    }
    return def?.markers?.find((m) => m.part === def.parts[i]?.id)?.label || n
  }
  const showDies = hasDies && !fallback && selected < 0 && ['inside', 'explode'].includes(mode)
  const finishPicker = !fallback && !diagram && !rgbUI && !lightUI && model.finish && p.rig?.finishes && (
    <FinishPicker
      place="stageFinish"
      spec={p.rig.finishes}
      value={model.finish.id}
      change={changeFinish || chooseSurface}
    />
  )
  const showSpread = staged && !showDies && !fallback && selected < 0 && mode === 'explode'
  return (
    <section
      data-shell-off={shellLayout?.bare}
      data-case-profile={model.caseProfile}
      data-case-edition={model.caseEdition}
      data-insert-id={model.insertId}
      data-rotors={model.rotors?.join(' ')}
      data-plate={p.rig?.info?.brackets ? metalwork : undefined}
      data-bay-loaded={bayStatus?.ready.join(' ')}
      data-bay-drives={bayStatus?.drives?.join(' ')}
      data-bay-displaced={bayStatus?.displaced?.join(' ')}
      data-product={p.id}
      data-stage={fallback ? 'fallback' : readiness}
      data-version={p._bundle?.version}
      className={
        'stage ' +
        (full ? 'immersive ' : '') +
        (fx.paper ? 'paper ' : '') +
        (explode ? 'exploded ' : '') +
        (tracking ? 'tracking' : '')
      }
      ref={root}
      data-board={def?.id}
      data-site={site?.n}
      data-chip-side={site ? (site.back ? 'back' : 'front') : undefined}
      data-component={p.type && selected >= 0 ? selected : undefined}
      data-view={diagram ? 'map' : tracking ? 'tracks' : item ? 'macro' : mode}
      data-ready={active && readiness === 'ready'}
      data-selected={item?.id ?? (bayPicker ? p.detail?.[selected]?.id : undefined)}
      aria-label={msgText('atlas.interactiveHardwareModel')}
      onPointerDown={(e) => {
        if (!(e.target instanceof Element)) return
        if (menu && !e.target.closest('.cam')) setMenu(false)
        if (lightUI && !e.target.closest('.tools')) showLight(false)
      }}
    >
      <div className="gridpaper"></div>
      {ink && plates.length > 0 && (
        <PackageCompare
          plates={plates}
          start={plate?.id}
          sampling={model.sample}
          close={() => showInk(false)}
          showModel={(chosen, asSample) => {
            const index =
              partId && chosen.parts.includes(partId)
                ? selected
                : (p.detail?.findIndex((q) => chosen.parts.includes(q.id)) ?? -1)
            if (index >= 0) pick(index)
            sampleFor(asSample ? chosen.id : '')
            showInk(false)
          }}
        />
      )}
      <div className="shadow"></div>
      {!fallback &&
        !envelope &&
        !electrical &&
        ['inside', 'explode', 'bare'].includes(mode) &&
        p.modelReview?.inside && (
          <small className="sectionBasis frosted modelBasis">{$t(p.modelReview.inside)}</small>
        )}
      {!fallback && envelope && (
        <small className="sectionBasis frosted">
          {frontOnly
            ? msgText('atlas.frontExteriorVerifiedRearPending')
            : msgText('atlas.exteriorOnlyInternalLayoutUnverified')}
        </small>
      )}
      {!fallback && !envelope && p.drive?.visiblePackages && (mode === 'inside' || mode === 'explode') && (
        <small className="sectionBasis frosted">{msgText('atlas.reconstructedFromATeardownOfOneSide')}</small>
      )}
      {packed ? (
        <div className="packageHost" inert={diagram} />
      ) : (
        active && (
          <canvas
            key={p.id + attempt + (compatibility === p ? '-local' : '-worker')}
            inert={diagram}
            tabIndex={0}
            role="img"
            aria-label={msgText('phrases.interactiveModelOfArrowKeysRotateAnd', p.name)}
          ></canvas>
        )
      )}
      {active && readiness === 'loading' && !fallback && (
        <div className="packageLoading" role="status">
          {(!p.trial || p.cover) && <img src={asset(p)} alt="" />}
          <span>{msgText('atlas.assemblingModel')}</span>
        </div>
      )}
      {bayPicker &&
        !fallback &&
        readiness === 'ready' &&
        bayStatus &&
        (bayStatus.failed.length > 0 || bayStatus.pending > 0) && (
          <div className="bayProgress frosted" role="status">
            {bayStatus.pending > 0 && (
              <span>
                {msgText('builder.loading')} {$t(bayStatus.pending)} {msgText('atlas.drives')}
              </span>
            )}
            {bayStatus.failed.length > 0 && (
              <>
                <span>
                  {bayStatus.failed.length} {msgText('atlas.drivesCouldNotBeShown')}
                </span>
                <button onClick={() => retryBay((n) => n + 1)}>{msgText('shell.retry')}</button>
              </>
            )}
          </div>
        )}
      {fallback && (
        <div className="fallback">
          {(!p.trial || p.cover) && <img alt={$t(p.name)} src={asset(p)} />}
          <p className="stageError" role="alert">
            {$t(fail || msgText('atlas.webglIsUnavailable'))}{' '}
            {msgText('atlas.browseAnnotationsInThePartsList')}
            <button onClick={() => reload((n) => n + 1)}>{msgText('shell.retry')}</button>
          </p>
        </div>
      )}
      {item?.kind === 'mounts' && def?.mounts && !fallback && (
        <svg className="mountOverlay">
          {def.mounts
            .filter((q) => !hole || q.n === hole)
            .map((q) => (
              <g key={q.n} data-bore={q.n} onClick={() => setHole(q.n)}>
                <circle r="11" />
                <text x="15" y="4">
                  {$t(String(q.n).padStart(2, '0'))}
                </text>
              </g>
            ))}
        </svg>
      )}
      {tracking && model.plan && session && controls && (
        <LaneDrawing
          plan={model.plan}
          inspect={inspect}
          mux={model.mux}
          trace={(key: string) => {
            const edge = session.edges[key]
            if (kind === 'cpu') controls.branch(key)
            else if (edge) controls.follow(indexFor(session.def, edge.part), key)
          }}
        />
      )}
      {groupMode && session && controls && !model.mux && labels && !fallback && (
        <Footprints
          session={session}
          visibility={visibility}
          selected={selected}
          focus={() => doIt('focus')}
          mode={groupMode}
          single={single}
          length={model.length}
          setLength={setLength}
          select={pick}
          tracking={tracking}
          channel={channel}
          setChannel={setChannel}
          onTrace={controls.trace}
          onMap={open}
          diagram={diagram}
        />
      )}
      {tracking && model.plan && controls && (
        <RouteControl
          visibility={visibility}
          {...controls}
          diagram={diagram}
          plan={model.plan}
          {...{ memoryMode, setMemoryMode, channel, setChannel, length: model.length, setLength, single }}
        />
      )}
      {electrical && (
        <PowerPath
          p={p}
          step={electrical}
          onStep={selectPower}
          close={endPower}
          pick={pick}
          openPower={openPower}
        />
      )}
      {readingPower && p.type === 6 && (
        <React.Suspense
          fallback={
            <div className="architectureWait" role="status">
              {msgText('atlas.openingArchitectureDiagram')}
            </div>
          }
        >
          <PowerAtlas
            p={p}
            initial={
              electrical?.node?.id || p.power?.nodes.find((q) => partId && q.parts.includes(partId))?.id
            }
            close={() => readPower(false)}
            locate={
              !fallback && p.power
                ? (id: string, whole: boolean) => {
                    readPower(false)
                    selectPower(id, whole)
                  }
                : undefined
            }
            pick={(i: number) => {
              readPower(false)
              pick(i)
            }}
          />
        </React.Suspense>
      )}
      {fallback && p.type === 6 && (
        <button className="powerFallback" onClick={openPower}>
          {msgText('atlas.powerArchitecture')}
        </button>
      )}
      <div
        className={
          'annotations ' +
          (readiness === 'loading' ||
          !labels ||
          fallback ||
          groupMode ||
          naked ||
          tracking ||
          diagram ||
          rgbUI ||
          electrical
            ? 'off'
            : '')
        }
      >
        <svg width="100%" height="100%">
          {p.parts.map((_, i) => (
            <polyline key={i} className={'connector ' + (selected === i || hover === i ? 'hot' : '')} />
          ))}
        </svg>
        {p.parts.map(([n = ''], i) => (
          <button
            key={i}
            className={'pin ' + (selected === i || hover === i ? 'hot' : '')}
            data-omitted={visibility?.isHidden(i) || undefined}
            aria-label={msgText('phrases.view2', n)}
            aria-pressed={selected === i}
            onPointerEnter={(e) => {
              if (e.pointerType === 'mouse') setHover(i)
            }}
            onPointerLeave={() => setHover(-1)}
            onClick={() => pick(i === selected ? -1 : i)}
          >
            <i aria-hidden="true" />
            <span>{$t(markerName(n, i))}</span>
          </button>
        ))}
      </div>
      {!caseLayout && finishPicker}
      {!fallback && (
        <div className="stageTop" inert={diagram} data-case-finish={caseLayout && model.finish?.id}>
          <div
            role="group"
            aria-label={msgText('atlas.modelView')}
            onKeyDown={browseButtons}
            className={'seg frosted' + (p.chassis ? ' caseViews' : '')}
          >
            <button aria-pressed={mode === 'normal'} onClick={() => view('normal')}>
              <Box />
              {msgText('atlas.3dView')}
            </button>
            {!envelope && (
              <button aria-pressed={mode === 'explode'} onClick={() => view('explode')}>
                <Layers3 />
                {msgText('atlas.explodedView')}
              </button>
            )}
            {!!p.type && (
              <>
                {!envelope &&
                  !(p.type === 5 && p._bundle?.adapter === 'assembly' && !p.assembly?.interior) && (
                    <button
                      className="insideBtn"
                      title={hasDies ? msgText('atlas.removeTheLidToInspectTheDies') : $t(undefined)}
                      aria-pressed={mode === 'inside'}
                      onClick={() => view('inside')}
                    >
                      {p.chassis ? msgText('builder.openSide') : msgText('atlas.internals')}
                    </button>
                  )}
                {bayPicker && (
                  <button aria-pressed={mode === 'trays'} onClick={() => view('trays')}>
                    {msgText('atlas.drivesInstalled')}
                  </button>
                )}
                {p.chassis && (
                  <>
                    <button aria-pressed={mode === 'frame'} onClick={() => view('frame')}>
                      {msgText('atlas.bareFrame')}
                    </button>
                    <button aria-pressed={mode === 'rear'} onClick={() => view('rear')}>
                      {msgText('atlas.rearPanel')}
                    </button>
                  </>
                )}
                {!frontOnly && (
                  <button className="rearToggle" aria-pressed={mode === 'back'} onClick={() => view('back')}>
                    {msgText('builder.back')}
                  </button>
                )}
              </>
            )}
            {powerId && (
              <button
                className="powerAction"
                aria-pressed={!!electrical}
                onClick={() => (electrical ? endPower() : selectPower(powerId))}
              >
                {msgText('atlas.powerPath')}
              </button>
            )}
            {rotating && (
              <button
                aria-label={
                  caseLayout
                    ? model.spinning
                      ? msgText('builder.stopSlowRotation')
                      : msgText('builder.slowSpin')
                    : undefined
                }
                aria-pressed={model.spinning}
                onClick={() => {
                  if (model.uncovered || (selected >= 0 && !inspectFans) || side === 'explode') view('normal')
                  if (steps && !model.spinRatio) changeLimit(steps.length - 1)
                  else setSpinning(!model.spinning)
                }}
              >
                {model.spinning ? msgText('builder.stop') : msgText('builder.slow')}
              </button>
            )}
            {def && (
              <>
                <button className="rearToggle" aria-pressed={mode === 'bare'} onClick={() => view('bare')}>
                  {msgText('atlas.barePcb')}
                </button>
                {!frontOnly && (
                  <button className="rearToggle" aria-pressed={mode === 'back'} onClick={() => view('back')}>
                    {msgText('builder.back')}
                  </button>
                )}
                <button className="rearToggle" aria-pressed={mode === 'io'} onClick={() => view('io')}>
                  {msgText('atlas.rearIO')}
                </button>
              </>
            )}
          </div>
          {shellLayout && chooseShell && (
            <div className="shellAction">
              <button
                type="button"
                className="shellSwitch"
                aria-pressed={shellLayout.bare}
                title={$t(shellLayout.note || msgText('atlas.checkCoolingAndSupportHardwareBeforeOperating'))}
                onClick={() => chooseShell(!shellLayout.bare)}
              >
                {shellLayout.bare ? <Package /> : <PackageOpen />}
                {shellLayout.bare ? msgText('builder.reinstall') : msgText('atlas.removeShell')}
                <span>{shellLayout.currentLength.toFixed(2)} mm</span>
              </button>
            </div>
          )}
          {caseLayout && chooseProfile && <CaseProfileSelect profile={caseLayout} choose={chooseProfile} />}
          {caseLayout?.edition ? (
            <CaseEditionSelect profile={caseLayout} choose={chooseEdition} compact />
          ) : (
            caseLayout && finishPicker
          )}
          <div className="tools">
            <HiddenParts
              visibility={visibility}
              selected={selected}
              onOpen={() => {
                setMenu(false)
                showLight(false)
                closeRGB()
              }}
            />
            {p.type === 6 && (
              <button
                className="quickLens psuDiagram"
                aria-label={msgText('atlas.powerArchitecture')}
                title={msgText('atlas.comparePsuArchitectureAndTopology')}
                onClick={openPower}
              >
                <PowerIcon size={16} />
                <span>{msgText('atlas.architectureDiagram')}</span>
              </button>
            )}
            {firstLens && (
              <button
                className="quickLens"
                title={lensTitle}
                aria-label={$t(lensTitle)}
                onClick={() =>
                  onLens ? onLens(firstLens.id) : (location.hash = p.id + '/die/' + firstLens.id)
                }
              >
                {diagramLens ? <Microchip size={16} /> : <Microscope size={16} />}
                <span>{lensName}</span>
              </button>
            )}
            <button
              className="labelSwitch"
              title={msgText('atlas.partLabels')}
              aria-pressed={labels}
              onClick={() => {
                setLabels(!labels)
                setSelected(-1)
                setHover(-1)
              }}
            >
              {msgText('atlas.partLabels')}
              <span className="toggle" />
            </button>
            <i className="divider" />
            {pixel && (
              <button
                className="rgb-entry pxEntry"
                title={msgText('shell.ledMatrix')}
                aria-label={msgText('shell.ledMatrix')}
                aria-expanded={rgbUI === 'matrix'}
                data-lit={pixel.program.enabled && !!pixel.program.brightness && !fx.clay}
                onClick={() => {
                  showLight(false)
                  highlight(null)
                  toggleRGB(rgbUI === 'matrix' ? false : 'matrix')
                }}
              >
                <Grid3X3 />
                <span>{msgText('atlas.dotMatrix')}</span>
              </button>
            )}
            {lighting && (
              <button
                className="rgb-entry"
                title={msgText('atlas.rgbLighting')}
                aria-label={msgText('atlas.rgbLighting')}
                aria-expanded={rgbUI === true}
                data-lit={lighting.power && !!lighting.brightness && !fx.clay}
                onClick={() => {
                  showLight(false)
                  if (rgbUI === true) closeRGB()
                  else {
                    highlight(null)
                    toggleRGB(true)
                  }
                }}
              >
                <i className="rgb-disc" />
                <span>RGB</span>
              </button>
            )}
            <IconBtn
              title={msgText('atlas.renderSettings')}
              onClick={() => {
                closeRGB()
                showLight(!lightUI)
              }}
            >
              <Aperture />
            </IconBtn>
            {lightUI && (
              <div className="frosted options">
                <b>{msgText('atlas.realTimeRendering')}</b>
                {(
                  [
                    ['paper', msgText('atlas.lightGrayStudio')],
                    ['clay', msgText('atlas.materialsOnly')],
                    ['ao', msgText('atlas.ambientOcclusion')],
                    ['gi', msgText('atlas.screenSpaceIndirectLighting')],
                    ['rgb', msgText('atlas.rgbEffectsAndBloom')],
                  ] as const
                ).map(([k, name]) =>
                  k === 'rgb' && !lighting ? null : (
                    <button
                      key={k}
                      className="labelSwitch"
                      aria-pressed={k === 'rgb' ? model.rgb : fx[k]}
                      disabled={!model.hdr && k !== 'rgb' && k !== 'clay'}
                      onClick={() =>
                        k === 'rgb' && lighting
                          ? setLighting({ ...lighting, power: !model.rgb })
                          : setFx({ ...fx, [k]: !fx[k] })
                      }
                    >
                      {$t(name)}
                      <span className="toggle" />
                    </button>
                  ),
                )}
                {packed && !p.assembly && (
                  <div className="panelDyes" role="group" aria-label={msgText('atlas.lightingColor')}>
                    {[
                      ['prism', msgText('atlas.spectrum')],
                      ['gold', msgText('atlas.amber')],
                      ['ice', msgText('atlas.iceBlue')],
                      ['red', msgText('atlas.vermilion')],
                      ['white', msgText('atlas.moonWhite')],
                    ].map(([recipe, title]) => (
                      <button
                        key={recipe}
                        data-recipe={recipe}
                        aria-label={$t(title)}
                        title={$t(title)}
                        aria-pressed={model.rgb && recipe === model.recipe}
                        onClick={() => {
                          setFx({ ...fx, recipe, rgb: true })
                          if (lighting)
                            setLighting({
                              ...lighting,
                              power: true,
                              groups: Object.fromEntries(
                                Object.entries(lighting.groups).map(([k, group]) => [
                                  k,
                                  { ...group, on: true, mode: 'native', paint: {} },
                                ]),
                              ),
                            })
                        }}
                      >
                        <i />
                      </button>
                    ))}
                  </div>
                )}
                <div className="lightingControls">
                  {(['ev', 'yaw'] as const).map((k, i) => (
                    <label key={k}>
                      {i ? msgText('atlas.lightDirection2') : msgText('atlas.exposure')}
                      <span>{$t(i ? fx[k] + '°' : (fx[k] > 0 ? '+' : '') + fx[k].toFixed(1) + ' EV')}</span>
                      <input
                        aria-label={i ? msgText('atlas.lightDirection2') : msgText('atlas.exposure')}
                        type="range"
                        min={i ? -180 : -2}
                        max={i ? 180 : 2}
                        step={i ? 1 : 0.1}
                        value={fx[k]}
                        onChange={(e) => setFx({ ...fx, [k]: +e.target.value })}
                      />
                    </label>
                  ))}
                  <div className="shotButtons">
                    <button
                      className="resetLight"
                      onClick={() =>
                        setFx({ ...fx, yaw: 0, ev: 0, rgb: true, recipe: def?.lighting?.initial })
                      }
                    >
                      {msgText('atlas.resetLighting')}
                    </button>
                    <button className="resetLight" onClick={() => viewer.current?.photo()}>
                      {msgText('atlas.exportPng')}
                    </button>
                  </div>
                </div>
                <small>
                  {model.hdr ? (
                    <>
                      {model.focal} mm ·{' '}
                      {packed
                        ? msgText('atlas.blends10FramesWhenStill')
                        : msgText('atlas.blends16FramesWhenStill')}
                    </>
                  ) : (
                    msgText('atlas.hdrUnavailableUsingBasicLighting')
                  )}
                </small>
              </div>
            )}
            <IconBtn
              title={full ? msgText('atlas.exitFullScreen2') : msgText('atlas.fullScreen')}
              onClick={() => setFull(!full)}
            >
              {full ? <Minimize /> : <Maximize />}
            </IconBtn>
          </div>
        </div>
      )}
      {!fallback && !diagram && rgbUI === 'matrix' && pixel && (
        <PixelEditor onDock={reframeDesk} key={p.id} master={!fx.clay} screen={pixel} close={closeRGB} />
      )}
      {!fallback && !diagram && lighting && rgbUI === true && (
        <RGBPanel
          onDock={reframeDesk}
          key={p.id}
          layout={emitters}
          width={p.assembly?.width}
          value={lighting}
          inspect={highlight}
          stored={stored}
          onChange={setLighting}
          close={closeRGB}
          clay={fx.clay}
          onShow={() => setFx({ ...fx, clay: false })}
        />
      )}
      {!fallback &&
        !diagram &&
        !rgbUI &&
        !lightUI &&
        selected === -1 &&
        (!model.uncovered || caseLayout?.openSeat) &&
        side !== 'explode' &&
        (installed || (model.spinning && !!demo?.length)) && (
          <CoolingDock
            inserts={inserts}
            installed={installed}
            choose={selectInsert}
            spinning={model.spinning}
            pace={pace}
            setPace={changePace}
            hubs={demo}
          />
        )}
      {!fallback && (
        <div className="viewerNav" hidden={diagram} inert={diagram}>
          <div className="cam">
            {menu && (
              <div className="cameraMenu frosted">
                {def && (
                  <>
                    <button onClick={() => view('bare')}>{msgText('atlas.barePcb')}</button>
                    <button
                      onClick={() => {
                        setMenu(false)
                        view('io')
                      }}
                    >
                      {msgText('atlas.rearIO')}
                    </button>
                    <button
                      onClick={() => {
                        setMenu(false)
                        view('ioBack')
                      }}
                    >
                      {msgText('atlas.iOSolderSide')}
                    </button>
                  </>
                )}
                {[
                  msgText('atlas.front'),
                  msgText('builder.back'),
                  msgText('atlas.rotateLeft'),
                  msgText('atlas.rotateRight'),
                ].map((s, i) => (
                  <button
                    key={i}
                    onClick={() => {
                      if (i < 2 && def) view(i ? 'back' : 'front')
                      else if (i === 1 && p.type) view('back')
                      else {
                        if (i < 2) {
                          pick(-1)
                          setSide('normal')
                          setExplode(false)
                        }
                        doIt(['front', 'back', 'left', 'right'][i] ?? 'reset')
                      }
                      if (i < 2) setMenu(false)
                    }}
                  >
                    {$t(s)}
                  </button>
                ))}
              </div>
            )}
            <div className="frosted zoom">
              <LensControl
                value={model.focal}
                initial={lensDefault}
                onChange={changeFocal}
                onOpen={() => setMenu(false)}
              />
              <IconBtn title={msgText('atlas.zoomIn')} onClick={() => doIt('in')}>
                <Plus />
              </IconBtn>
              <IconBtn title={msgText('atlas.zoomOut')} onClick={() => doIt('out')}>
                <Minus />
              </IconBtn>
            </div>
            <div className="frosted zoom">
              <IconBtn
                title={msgText('atlas.selectView')}
                aria-expanded={menu}
                onClick={() => setMenu(!menu)}
              >
                <Scan />
              </IconBtn>
              <IconBtn
                title={msgText('atlas.resetView')}
                onClick={() => {
                  view('normal')
                }}
              >
                <RotateCcw />
              </IconBtn>
            </div>
          </div>
          <button
            className="axisButton"
            title={msgText('atlas.resetView')}
            aria-label={msgText('atlas.axesResetView')}
            onClick={() => {
              view('normal')
            }}
          >
            <svg className="axis" viewBox="-38 -38 76 76">
              {['X', 'Y', 'Z'].map((a, i) => (
                <g key={a} style={{ color: ['#ff827e', '#8fdfad', '#72aaff'][i] }}>
                  <line stroke="currentColor" strokeWidth="1.55" />
                  <text fill="currentColor" textAnchor="middle">
                    {$t(a)}
                  </text>
                </g>
              ))}
              <circle r="3" fill="#eef3f8" />
            </svg>
          </button>
          {showDies && cpuDies && (
            <CpuLayers
              dies={cpuDies}
              pick={pick}
              amount={cpuSpread}
              setAmount={setCpuSpread}
              exploded={mode === 'explode'}
            />
          )}
          {showSpread && <SpreadControl amount={cpuSpread} setAmount={setCpuSpread} />}
          {!showSpread && !showDies && !groupMode && !tracking && !diagram && !electrical && (
            <div className="guide">
              {def && selected < 0 && <MapButton onClick={open} />}
              <span>
                <Orbit />
                {msgText('atlas.dragToRotate')}
              </span>
              <span>
                <Mouse />
                {msgText('atlas.scrollToZoom')}
              </span>
              <span>
                <MousePointer2 />
                {msgText('atlas.selectAPart')}
              </span>
            </div>
          )}
        </div>
      )}
      {!groupMode && !tracking && !diagram && p.parts[current] && (
        <div className={'tip frosted ' + (selected < 0 ? 'hovered' : '')} role="status">
          <div>
            <b>{$t(detail?.title || p.parts[current][1])}</b>
            {detail?.source ? (
              <a className="manual" target="_blank" rel="noreferrer" href={detail.source}>
                {detail.page
                  ? msgText('phrases.manualP', detail.page)
                  : $t(detail.sourceText || msgText('atlas.teardownReference'))}
              </a>
            ) : (
              <small className={detail?.provisional ? 'provisional' : undefined}>
                {detail?.gradeText
                  ? $t(detail.gradeText)
                  : detail?.grade === 'inferred'
                    ? msgText('atlas.partlyInferred')
                    : detail?.grade === 'verified'
                      ? msgText('atlas.verifiedInReferences')
                      : detail?.grade === 'observed' || detail?.view === 'back'
                        ? msgText('atlas.photoReconstruction')
                        : msgText('atlas.approximateLocation')}
              </small>
            )}
            {selected >= 0 && !fallback && (
              <PartEye
                visibility={visibility}
                index={selected}
                caption
                onToggle={(e) => {
                  setTimer(-1)
                  setHover(-1)
                  if (e.detail === 0)
                    requestAnimationFrame(() =>
                      root.current
                        ?.querySelector<HTMLElement>('.hiddenTrigger')
                        ?.focus({ preventScroll: true }),
                    )
                }}
              />
            )}
            {selected >= 0 && !fallback && (
              <button className="focusPart" onClick={() => doIt('focus')}>
                <ZoomIn />
                {msgText('atlas.closeUp')}
              </button>
            )}
            {selected >= 0 && (
              <IconBtn
                title={msgText('atlas.hideLabels')}
                onClick={() => {
                  setSelected(-1)
                  setHover(-1)
                }}
              >
                <X />
              </IconBtn>
            )}
          </div>
          {selected >= 0 && plate && (
            <button type="button" className="microInline" onClick={() => showInk(true)}>
              {msgText('atlas.compareMarkings')}
            </button>
          )}
          {selected >= 0 && socket && (
            <div role="group" className="contactFaces" aria-label={msgText('atlas.socketAssembly')}>
              <div>
                {[
                  ['covered', msgText('atlas.closeCover')],
                  ['lift', msgText('atlas.removeCover')],
                  ['detail', msgText('atlas.pinArray')],
                ].map(([key, title]) => (
                  <button
                    type="button"
                    key={key}
                    aria-pressed={(model.socketMode || 'detail') === key}
                    onClick={() =>
                      setPartView({ product: p.id, part: selected, mode: 'macro', socketMode: key })
                    }
                  >
                    {$t(title)}
                  </button>
                ))}
              </div>
            </div>
          )}
          {model.sample && (
            <button type="button" className="microInline" onClick={() => sampleFor('')}>
              {msgText('atlas.sampleMarkingsShowInstalledComponent')}
            </button>
          )}
          {selected >= 0 &&
            lenses
              .filter((d) => microscopePart(p, d) === selected)
              .map((d) => (
                <a
                  className="microInline"
                  key={d.id}
                  href={onLens ? '#' + d.id : '#' + p.id + '/die/' + d.id}
                  onClick={
                    onLens
                      ? (e) => {
                          e.preventDefault()
                          onLens(d.id)
                        }
                      : undefined
                  }
                >
                  {d.kind === 'package'
                    ? d.architecture === false
                      ? msgText('atlas.packageCloseUp')
                      : msgText('atlas.packageAndArchitecture')
                    : d.relationship === 'comparison'
                      ? msgText('atlas.sameGenerationReference')
                      : d.kind === 'architecture'
                        ? msgText('atlas.viewArchitectureRegions')
                        : msgText('atlas.viewDieMicrograph')}{' '}
                  ↗
                </a>
              ))}
          {core && !fallback && (
            <div className="contactFaces vramFaces">
              <div role="group" aria-label={msgText('atlas.gpuDieView')}>
                {[
                  ['', msgText('atlas.boardLocation')],
                  ['core', msgText('atlas.readTopMarkings')],
                ].map(([value, name]) => (
                  <button
                    type="button"
                    key={value}
                    aria-pressed={model.vramMode === value}
                    onClick={() => setVram(value)}
                  >
                    {$t(name)}
                  </button>
                ))}
              </div>
            </div>
          )}
          {vram && !fallback && (
            <div className="contactFaces vramFaces">
              <div role="group" aria-label={msgText('atlas.vramPackageView')}>
                {[
                  ['', msgText('atlas.boardLocation')],
                  ['top', msgText('atlas.readTopMarkings')],
                  ['balls', msgText('atlas.solderBallSide')],
                ].map(([value, name]) => (
                  <button
                    type="button"
                    key={value}
                    aria-pressed={model.vramMode === value}
                    onClick={() => setVram(value)}
                  >
                    {$t(name)}
                  </button>
                ))}
              </div>
              {model.vramMode === 'balls' && kpa && (
                <a
                  className="microInline"
                  href="https://datasheet.octopart.com/MT61K512M32KPA-14%3AB-Micron-datasheet-149529543.pdf#page=6"
                  target="_blank"
                  rel="noreferrer"
                >
                  {msgText('atlas.kpaPackageTwo518Arrays')}
                </a>
              )}
              {model.vramMode === 'balls' && !kpa && (
                <a
                  className="microInline"
                  href="https://www.tomshardware.com/pc-components/gpus/what-is-gddr7-memory"
                  target="_blank"
                  rel="noreferrer"
                >
                  {msgText('atlas.sc28ReferenceTwo719Arrays')}
                </a>
              )}
            </div>
          )}
          {selected >= 0 && detail && p.assembly?.print && (
            <PrintReview key={p.id + ':' + selected} assembly={p.assembly} area={detail.id} />
          )}
          {contactView && !fallback && (
            <ContactFaces
              gauge={contactView}
              face={edgeFace}
              onFace={(f) => (f === edgeFace ? doIt('focus') : setEdgeFace(f))}
            />
          )}
          <p>
            {model.vramMode === 'balls' && kpa && !fallback
              ? msgText('atlas.180SolderBalls075MmPitch')
              : model.vramMode === 'balls' && !fallback
                ? msgText('atlas.266SolderBalls073MmHorizontal')
                : model.vramMode === 'top' && p.id === 'pro6000' && !fallback
                  ? msgText('atlas.1412MmDoubleSidedVramThe')
                  : model.vramMode === 'top' && !fallback
                    ? msgText('atlas.1412MmMoldedEpoxyTheDot')
                    : contactView && !fallback
                      ? msgText(
                          'phrases.pitchMmOffsetMm',
                          contactView.pitch.toFixed(2),
                          contactView.stagger.toFixed(2),
                          contactView.type === 'm2-m' ? msgText('atlas.mKey2') : msgText('atlas.bMKey'),
                        )
                      : site
                        ? $t(
                            <>
                              <strong className="chipReading">{$t(site.name)}</strong>
                              {site.role === 'vacancy'
                                ? p.drive?.empty
                                  ? msgText('atlas.nandFootprintEmpty')
                                  : site.w * site.h > 190
                                    ? msgText('atlas.sameSizeAsMediaPackageEmpty')
                                    : msgText('atlas.smallFootprintPurposeUnknown')
                                : site.role === 'dram'
                                  ? $t(p.module?.mark || p.module?.ic || p.memory + ' ' + p.cell)
                                  : site.role === 'media'
                                    ? $t(p.drive?.flashMark || p.flash)
                                    : $t(p.drive?.cacheMark || p.drive?.cache)}
                            </>,
                          )
                        : $t(p.parts[current][2] || detail?.description)}
          </p>
          {diodeView && p.assembly && !fallback && (
            <EmitterMap
              layout={emitters}
              width={p.assembly.width}
              inspect={highlight}
              pick={(s) => locate(s ? { ...s, product: p.id } : null)}
              spot={model.lightPoint}
            />
          )}
          {cluster && selected >= 0 && !fallback && (
            <SitePicker group={cluster} site={site} part={selected} pick={pick} />
          )}
          {showBuses && !fallback && (
            <div role="group" aria-label={msgText('atlas.hostBranch')} className="branchPicker">
              {(
                [
                  ['', msgText('shell.all')],
                  ['nand', 'QLC'],
                  ['optane', msgText('atlas.optane')],
                ] as const
              ).map(([value, title]) => (
                <button
                  data-route={value}
                  key={value}
                  aria-pressed={model.branch === value}
                  onClick={() => chooseBus(value)}
                >
                  {value && <i />}
                  {$t(title)}
                  {value ? ' ×2' : ''}
                </button>
              ))}
            </div>
          )}
          {cartridge && !fallback && (
            <div className="dieScrub bearingLift">
              <label>
                <span>{msgText('atlas.shaftRemoval')}</span>
                <input
                  type="range"
                  aria-label={msgText('atlas.shaftRemoval')}
                  min={0}
                  max={100}
                  step="1"
                  value={Math.round(model.bearingLift * 100)}
                  aria-valuetext={Math.round(model.bearingLift * 100) + '%'}
                  onChange={(e) => setSlice({ product: p.id, value: +e.target.value / 100 })}
                />
              </label>
              <button onClick={() => setSlice({ product: p.id, value: model.bearingLift ? 0 : 1 })}>
                {model.bearingLift ? msgText('atlas.reinsertShaft') : msgText('atlas.pullOutShaft')}
              </button>
            </div>
          )}
          {selected >= 0 && fan && (p.fan || inspectFans) && !fallback && (
            <FanControl
              f={fan}
              limit={fanLimit}
              change={changeLimit}
              enabled={model.spinning}
              toggle={() => setSpinning(!model.spinning)}
              lit={model.rgb}
              setLit={(value) =>
                lighting ? setLighting({ ...lighting, power: value }) : setFx({ ...fx, rgb: value })
              }
              selected={selected}
            />
          )}
          {!!section && p.drive && !fallback && (
            <DieScrub
              drive={p.drive}
              deck={deck}
              cut={dieCut}
              onCut={(value) => setSlice({ product: p.id, part: selected, value })}
            />
          )}
          {peerSet && !fallback && (
            <div
              className={'sampleSwitch pinSet' + (peerSet.banks ? ' banks' : '')}
              role="group"
              aria-label={$t(peerSet.name)}
            >
              {banks && faces && faces.length > 1 ? (
                <div className="bankFaces" style={{ gridRow: 'span ' + banks.length }}>
                  {faces.map((s) => (
                    <button
                      key={s.name}
                      type="button"
                      aria-label={msgText('phrases.overview', s.name)}
                      title={msgText('phrases.overview', s.name)}
                      aria-pressed={s === peerSet}
                      onClick={() => pick(s.root)}
                    >
                      {$t(s.name.replace('显存', ''))}
                      <small>{msgText('shell.all')}</small>
                    </button>
                  ))}
                </div>
              ) : (
                <button
                  style={{ gridRow: peerSet.banks ? 'span ' + peerSet.banks.length : undefined }}
                  aria-pressed={selected === peerSet.root}
                  onClick={() => pick(peerSet.root)}
                >
                  {msgText('shell.all')}
                </button>
              )}
              {banks
                ? banks.map(([title, group]) => (
                    <div
                      key={title}
                      className="chipBank"
                      style={{ '--sockets': Math.max(...banks.map((b) => b[1].length)) }}
                    >
                      <span>{$t(title)}</span>
                      {group.map((i, j) => (
                        <button
                          key={i}
                          title={$t(p.parts[i]?.[0])}
                          aria-label={$t(p.parts[i]?.[0])}
                          aria-pressed={selected === i}
                          onClick={() => pick(i)}
                        >
                          {$t(faces && faces.length > 1 ? j + 1 : p.parts[i]?.[0])}
                        </button>
                      ))}
                    </div>
                  ))
                : peerSet.indices.map((i) => (
                    <button key={i} aria-pressed={selected === i} onClick={() => pick(i)}>
                      {$t(p.parts[i]?.[0])}
                    </button>
                  ))}
            </div>
          )}
          {!peerSet && p.targets && selected >= 0 && !fallback && (
            <div className="sampleSwitch" role="group" aria-label={msgText('atlas.internals')}>
              {Object.entries(p.targets)
                .filter(([k, i]) => i >= 0 && k !== 'core')
                .map(([k, i]) => (
                  <button key={k} aria-pressed={selected === i} onClick={() => pick(i)}>
                    {$t(p.parts[i]?.[0])}
                  </button>
                ))}
            </div>
          )}
          {selected >= 0 && item?.kind === 'mounts' && def?.mounts && (
            <div className="holeButtons">
              {[0, ...def.mounts.map((m) => m.n)].map((n) => (
                <button key={n} aria-pressed={n === hole} onClick={() => setHole(n)}>
                  {n || msgText('shell.all')}
                </button>
              ))}
            </div>
          )}
          {!!p.type && selected >= 0 && !fallback && (
            <div className="partActions componentNav">
              <button onClick={() => pick(step(-1))}>
                <ArrowLeft />
                {msgText('atlas.previous')}
              </button>
              {hasDies && detail?.kind === 'die' ? (
                <button onClick={() => view('inside')}>
                  <Layers3 />
                  {msgText('atlas.dieOverview')}
                </button>
              ) : (
                <button onClick={() => view('explode')}>
                  <Layers3 />
                  {msgText('atlas.explodedOverview')}
                </button>
              )}
              <button onClick={() => pick(step(1))}>
                {msgText('atlas.next')}
                <ArrowRight />
              </button>
            </div>
          )}
          {impellers && (
            <div className="wifiControls">
              <button aria-pressed={spinning} onClick={() => setSpinning(!spinning)}>
                {spinning
                  ? msgText('atlas.stopRotation')
                  : impellers.length === 2
                    ? msgText('atlas.spinBothFansSlowly')
                    : msgText('atlas.slowRotor')}
              </button>
            </div>
          )}
          {linkage && (
            <div className="wifiControls linkage" role="group" aria-label={$t(linkage.title)}>
              {linkage.states.map(([name, at]) => (
                <button
                  key={at}
                  aria-pressed={model.joint === at}
                  onClick={() => setOperation({ part: selected, at })}
                >
                  {$t(name)}
                </button>
              ))}
            </div>
          )}
          {wifiDetail && (
            <div className="wifiControls" role="group" aria-label={msgText('atlas.wiFiCardAssembly')}>
              {(
                [
                  ['closed', msgText('atlas.assembled')],
                  ['open', msgText('atlas.openCover')],
                  ['out', msgText('atlas.removeWiFiCard')],
                ] as const
              ).map(([value, label]) => (
                <button
                  key={value}
                  aria-pressed={model.wifiView === value}
                  onClick={() => setWireless({ part: selected, mode: value })}
                >
                  {$t(label)}
                </button>
              ))}
            </div>
          )}
          {def && selected >= 0 && !fallback && (
            <div className="partActions">
              {item?.kind === 'antenna' && (
                <button onClick={() => pick(indexFor(def, 'wifi'))}>{msgText('atlas.viewWiFiCard')}</button>
              )}
              {wifiDetail && (
                <>
                  <button onClick={() => pick(indexFor(def, item.kind === 'wifiSlot' ? 'wifi' : 'wifiSlot'))}>
                    {item.kind === 'wifiSlot' ? msgText('atlas.showCard') : msgText('atlas.showSocket')}
                  </button>
                  <button onClick={() => pick(indexFor(def, 'antenna'))}>
                    {msgText('atlas.antennaSocket')}
                  </button>
                </>
              )}
              {kind && controls && (
                <button className="traceAction" onClick={controls.trace}>
                  <Orbit />
                  {kind === 'usb4'
                    ? def.usbLabels
                      ? msgText('atlas.configurePort')
                      : msgText('atlas.configureBothPorts')
                    : msgText('atlas.traceLanes2')}
                </button>
              )}
              <MapButton onClick={open} />
            </div>
          )}
          {selected >= 0 && detail?.kind && ['shield', 'back', 'ioBack'].includes(detail.kind) && (
            <button
              className="ioFlip"
              onClick={() => {
                setExplode(false)
                view(detail.kind === 'ioBack' ? 'io' : 'ioBack')
              }}
            >
              <Orbit />
              {detail.kind === 'ioBack'
                ? msgText('atlas.showConnectorFace')
                : msgText('atlas.showIOSolderSide')}
            </button>
          )}
          {detail && selected >= 0 && detail.pins && (
            <div className="pinout">
              <small>
                {msgText('atlas.signalGroups')} {$t(detail.name || detail.label)}　
                {msgText('atlas.checkTheManualForConnectorOrientation')}
              </small>
              {detail.pins.map((row, r) => (
                <div key={r}>
                  {row.map((s, i) => (
                    <em className={!s ? 'void' : ''} key={i}>
                      {$t(s ?? msgText('atlas.missing'))}
                    </em>
                  ))}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
      {diagram && controls && (
        <Fabric key={selected} {...controls} scope={kind} channel={channel} close={closeMap} />
      )}
    </section>
  )
}
