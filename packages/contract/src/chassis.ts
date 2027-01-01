import { CardLayout, DriveSize } from '@partscope/fit/specs-storage'
import { PsuForm } from '@partscope/fit/specs-power'
// Mechanical data travel with the edition that produced the GLB. The station
// never guesses a tray from a product name or from overall case dimensions.
import { z } from 'zod'
import { validCarrier } from '@partscope/fit/mount-pattern'
import { riserIssue, rearDirectIssue } from '@partscope/fit/riser'
import { inspectWiring, wiringSpec } from './wiring.ts'
import { caseProfileId, exampleSchema } from './registration.ts'

const mm = z.number().finite().min(-5000).max(5000)
const point = z.tuple([mm, mm, mm])
const axis = point.refine((a) => Math.abs(Math.hypot(...a) - 1) < 1e-4, '安装方向需要单位向量')
const length = mm.positive(),
  name = z.string().trim().min(1).max(256)
const webLink = z
  .url({ protocol: /^https?$/ })
  .max(2048)
  .refine((value) => {
    try {
      const u = new URL(value)
      return /^https?:\/\//.test(value) && !u.username && !u.password && !/[\s\\]/.test(value)
    } catch {
      return false
    }
  }, '只允许无凭据的公开网页')
const profileUrl = webLink.refine((url) => url.startsWith('https://'), '布局链接需要 HTTPS')
const sizes = z.array(length).max(20)
const id = z.string().regex(/^[a-zA-Z0-9_.:-]{1,96}$/)
const bracket = z.array(id).max(512)
const box = z
  .object({ min: point, max: point })
  .refine(({ min, max }) => max.every((v, i) => v >= min[i]!), '开口边界颠倒')
// Receiver windows are indexed in the same order as the removable covers.
const receiver = z.object({
  version: z.literal(1),
  profile: z.enum(['full', 'low']),
  pitch: length,
  out: axis,
  up: axis,
  across: axis,
  sheet: length,
  windows: z
    .array(
      z.object({
        position: z.number().int().positive(),
        at: point,
        width: length,
        height: length,
        radius: mm.nonnegative(),
        lock: z.object({
          at: point,
          axis,
          radius: length,
          deckThickness: length,
          shankRadius: length,
          headRadius: length,
          bearingZ: mm.optional(),
          bearingAt: point.optional(),
          screws: bracket.optional(),
          grip: z
            .tuple([mm.nonnegative(), mm.nonnegative()])
            .refine(([a, b]) => a <= b, '夹持范围需从小到大')
            .optional(),
        }),
        guide: box,
        cover: bracket.min(1),
      }),
    )
    .min(1)
    .max(24),
})
const seat = z.object({ at: point, into: axis, owner: id.optional() })
const changeParts = {
  moves: z
    .array(z.object({ ids: bracket.min(1), translation: point }))
    .max(64)
    .optional(),
  hide: bracket.optional(),
  retain: bracket.optional(),
}
const uv = z.tuple([mm, mm])
// Complete list of clear, through openings in chassis XY. Do not default
// this to []: a tray with no dimensions is not a measured solid panel.
const trayWindow = z
  .object({ id, min: uv, max: uv, backZ: mm.optional() })
  .refine(({ min, max }) => max.every((v, i) => v > min[i]!), '托盘开窗必须有正宽度和高度')
const carrierShape = z.object({
  version: z.literal(1),
  travel: uv,
  sheet: length,
  headroom: length,
  // Bank indices follow the installed carrier's U axis, not the hose end.
  // The measured bearing excludes the cantilevered portion of the bank.
  throughFans: z.boolean().optional(),
  requiredBanks: z.array(z.number().int().min(0).max(15)).min(1).max(16).optional(),
  bearing: uv.optional(),
  overhang: length.optional(),
  profile: z.array(uv).min(3).max(128),
  slots: z
    .array(z.object({ owner: id, at: uv, profile: z.array(uv).min(3).max(128).optional() }))
    .min(1)
    .max(256),
  stops: z
    .array(z.object({ owner: id, at: uv, radius: length, depth: length }))
    .max(128)
    .optional(),
  washer: z.object({ outside: length, inside: length, height: length, grade: name.optional() }).optional(),
  inspect: bracket,
  steps: z.array(name).max(8),
})
export type RailCarrier = z.infer<typeof carrierShape>
const carrier = carrierShape.refine(validCarrier, '长槽需要包含原点的凸截面和有效夹持厚度')
// Coordinates refer to the installed case, in millimetres. Only a
// captive run may be authored. The solver owns the free span.
const captive = {
  at: point,
  axis,
  source: webLink,
  fixed: z.array(point).min(2).max(96).optional(),
  hide: bracket.optional(),
  radius: z.number().min(0.4).lt(6).optional(),
}
const fanLead = z.object({
  chain: z
    .object({
      family: id,
      order: z.number().int().positive().max(64),
      limit: z.number().int().min(2).max(16),
    })
    .optional(),
  ...captive,
  device: name.optional(),
  pins: z.number().int().positive().max(12),
  volts: length.optional(),
  pitch: length.optional(),
  wireLength: length.optional(),
  amps: length.optional(),
  ratedAmps: length.optional(),
  startingCurrent: length.optional(),
  note: name.optional(),
})
const frontLead = z.object({
  ...captive,
  type: z.enum(['usb3', 'typeE', 'usb2', 'panel', 'audio', 'argb']),
  pins: z.literal(2).optional(),
  length: length.optional(),
})
const fanMount = seat.extend({
  railGroup: id.optional(),
  railFace: id.optional(),
  ...changeParts,
  id,
  label: name,
  size: length,
  pitch: length.optional(),
  // Obround opening at each corner. Gauge is the diameter probed through the rail.
  slotHole: z
    .object({ width: length.max(12), length, gauge: length })
    .refine((s) => s.gauge <= s.width && s.width <= s.length, '固定件量规应不大于槽宽，槽宽应不大于槽长')
    .optional(),
  owner: id,
  group: id.optional(),
  pattern: id.optional(),
  requirePsu: z.array(name).max(12).optional(),
  note: name.optional(),
  reducesGpuLength: z.boolean().optional(),
  reducesGpuThickness: z.boolean().optional(),
  maxThickness: length.optional(),
  thicknessByGpuSlots: z
    .array(z.object({ slots: length, max: mm.nonnegative() }))
    .min(1)
    .max(16)
    .refine((a) => a.every((x, i) => !i || x.slots > a[i - 1]!.slots), '显卡槽宽须递增')
    .optional(),
  // Outer seat to case wall along the fan's mounting normal, in mm.
  bracketReach: length.optional(),
  installedThickness: length.optional(),
  // Mounted envelope in chassis axes, for dedicated non-square fan assemblies.
  installedSpan: z.tuple([length, length, length]).optional(),
  installedPadDepth: mm.nonnegative().optional(),
  installed: bracket.optional(),
  lead: fanLead.optional(),
  flow: z.enum(['intake', 'exhaust']).optional(),
  outside: z.boolean().optional(),
})
const radiatorMount = seat.extend({
  // Zero reserves the entire graphics-card compartment for this rail.
  maxGpuLength: mm.nonnegative().optional(),
  railGroup: id.optional(),
  railFace: id.optional(),
  ...changeParts,
  carrier: carrier.optional(),
  clamp: z.strictObject({ min: length, max: length }).optional(),
  stackSteps: z
    .array(
      z.object({
        limit: length,
        moves: z
          .array(z.object({ ids: bracket.min(1), translation: point }))
          .min(1)
          .max(64),
      }),
    )
    .min(1)
    .max(16)
    .optional(),
  // A lip (e.g. a front I/O cover) can block only the longer tanks.
  stepClearance: z.strictObject({ above: length, minFan: length }).optional(),
  sandwich: z.object({ sheet: length, maxRadiator: length, maxFan: length }).optional(),
  id,
  label: name,
  owner: id,
  size: length,
  along: axis,
  fanIds: bracket,
  limit: length.optional(),
  maxLength: length.optional(),
  maxWidth: length.optional(),
})
const rearOption = z.object({
  id: z.string().regex(/^[a-zA-Z0-9_-]{1,40}$/),
  label: name,
  url: webLink.optional(),
  moves: z
    .array(
      z.object({ ids: bracket.min(1), translation: point, turns: z.number().int().min(0).max(3).optional() }),
    )
    .min(1)
    .max(64),
  fans: z.array(fanMount).max(64),
})
// Optional mounting choices travel with the case. Components are always
// transformed from their home placement, not from a previous selection.
const acLink = z.object({
  via: z.array(point).min(1).max(16).optional(),
  mounts: bracket.min(1).optional(),
  at: point,
  axis,
  radius: length,
  plug: id,
  plugAt: point,
  plugAxis: axis,
  exit: point,
  exitAxis: axis,
  length: length.optional(),
  minBendRadius: length.optional(),
})
const screws = z
  .object({
    length,
    sheet: length,
    diameter: length.optional(),
    thread: name.optional(),
    points: z
      .array(z.tuple([mm, mm]))
      .min(1)
      .max(12),
  })
  .refine((f) => f.length > f.sheet, '螺钉长度须超过安装耳的夹持厚度')
const position = z.object({
  id: z.string().regex(/^[a-zA-Z0-9_.-]{1,36}$/),
  label: name,
  note: name.optional(),
  offset: point.default([0, 0, 0]),
  into: axis.optional(),
  across: axis.optional(),
  viewAxis: axis.optional(),
  move: bracket.optional(),
  hide: bracket.optional(),
  show: bracket.optional(),
  factors: z.array(name).min(1).max(12).optional(),
  depth: z
    .tuple([length, length])
    .refine(([a, b]) => a <= b, '深度范围需从小到大')
    .optional(),
  moves: z
    .array(z.object({ ids: bracket.min(1), translation: point, rotation: point.optional() }))
    .max(64)
    .optional(),
  url: webLink.optional(),
  blocks: z.array(id).max(96).optional(),
  radiatorLimits: z
    .array(z.object({ ids: bracket.min(1), maxRadiator: length, note: name }))
    .min(1)
    .max(64)
    .optional(),
})
// firstSlot is the zero-based index into mounts.gpu.covers. Both mating
// points are measured at the finger tips in the final chassis frame (mm).
const riser = z.object({
  owner: id,
  at: point,
  along: axis,
  up: axis,
  face: z.literal('pegTip').default('pegTip'),
  gen: z.number().int().positive(),
  lanes: z.union([1, 2, 4, 8, 16].map((n) => z.literal(n))),
  folds: z.array(id).min(2).max(8).optional(),
  ribbon: z
    .strictObject({
      stock: bracket.min(1),
      length,
      paths: z
        .array(
          z.strictObject({
            owner: id,
            mount: id,
            window: z.int().min(1).max(16),
            offset: mm,
            bend: length,
            front: length,
            rear: length,
          }),
        )
        .min(1)
        .max(16),
    })
    .optional(),
  direct: z
    .strictObject({
      slots: z.int().min(1).max(16),
      firstPosition: z.int().min(1).max(16).default(1),
      covers: z.array(bracket.min(1)).min(1).max(16),
      lowProfile: z.boolean(),
      receiver: receiver.optional(),
      maxLength: length.optional(),
    })
    .optional(),
  host: z.object({
    owner: id,
    at: point,
    follow: z
      .object({
        ids: bracket.min(1),
        axis,
        min: mm.max(0),
        max: mm.min(0),
        paths: z
          .array(z.strictObject({ mount: id, offset: mm, owner: id, length, bend: length }))
          .min(1)
          .max(32)
          .optional(),
      })
      .optional(),
    covers: z
      .array(z.object({ offset: mm, ids: bracket.min(1) }))
      .min(1)
      .max(16)
      .optional(),
  }),
  positions: z
    .array(
      z.object({
        ...changeParts,
        id: position.shape.id,
        label: name,
        offset: point.default([0, 0, 0]),
        maxGpu: length.optional(),
        gpuD: length.optional(),
        firstSlot: z.number().int().nonnegative().default(0),
        show: bracket.optional(),
        url: position.shape.url,
        note: name.optional(),
      }),
    )
    .min(1)
    .max(16),
})
const guide = z.object({
  label: name,
  steps: z.array(name).min(1).max(10),
  url: webLink.optional(),
  ref: name.optional(),
})
const driveSeat = z.object({
  fastener: z.object({ code: id, thread: name, length, stack: length, grade: name.optional() }).optional(),
  refDepth: length.optional(),
  overhang: z.record(id, mm).optional(),
  owner: id,
  at: point,
  along: axis,
  normal: axis,
  show: bracket,
  hide: bracket,
})
const storage = z.object({
  version: z.literal(1),
  note: name.optional(),
  bays: z
    .array(
      z.object({
        id: id.max(48),
        label: name,
        formats: z.array(name).min(1).max(10),
        owner: id.optional(),
        note: name.optional(),
        excludes: bracket.optional(),
        fanSlots: bracket.optional(),
        requiresGpu: z.object({ maxDepth: length, slot: z.number().int().min(1).max(16) }).optional(),
        rails: bracket.optional(),
        external: z.boolean().optional(),
        side: z.boolean().optional(),
        allow: bracket.optional(),
        bus: z.array(name).max(12).optional(),
        maxHeight: length.optional(),
        maxDepth: length.optional(),
        maxWidth: length.optional(),
        stack: id.optional(),
        order: z.number().int().min(0).max(64).optional(),
        pitch: length.optional(),
        aperture: length.optional(),
        bridge: z.enum(['open', 'removable', 'fixed']).optional(),
        bridgeParts: bracket.optional(),
        bridgeNote: name.optional(),
        placements: z.record(name, driveSeat).optional(),
        donors: z
          .array(
            z.object({
              psuMount: bracket,
              hide: bracket,
              fanSlots: bracket,
              factors: position.shape.factors,
              maxPsuDepth: length.optional(),
              maxHeight: length.optional(),
              note: name.optional(),
            }),
          )
          .max(16)
          .optional(),
      }),
    )
    .max(64),
})
const obstruction = z
  .object({
    id,
    label: name,
    owners: bracket,
    driveDepth: z.literal(true).optional(),
    bays: bracket.max(64).optional(),
    note: name.optional(),
    length: length.optional(),
    width: length.optional(),
  })
  .refine(
    (o) =>
      o.driveDepth ? !!o.bays?.length && !!o.length && !o.width && !o.owners.length : !!o.owners.length,
    '按盘厚扣减卡长时只登记盘位和兜底限长，其他限位件须提供可拆分件',
  )
  .refine((o) => o.length != null || o.width != null, '可拆限位件缺少显卡长度或宽度上限')
// Bundled fans can ship in the accessories box. Kits describe recommended
// layouts by seat, without turning them into fixed nodes of the chassis.
const fanKit = z.object({
  id,
  label: name,
  source: webLink,
  note: name.optional(),
  items: z
    .array(
      z.object({
        slot: z.string().regex(/^[A-Za-z0-9._-]{1,36}$/),
        id: z.string().regex(/^[a-z0-9_-]{1,96}$/),
        quarter: z.number().int().min(0).max(3).optional(),
        reverse: z.boolean().optional(),
        insert: id.optional(),
        variant: z
          .string()
          .regex(/^[A-Za-z0-9_-]{1,20}$/)
          .optional(),
        rpmOffset: z.number().int().min(-500).max(500).optional(),
      }),
    )
    .min(1)
    .max(32),
})
const plugEnd = z.object({ at: point, axis, up: axis.optional(), length: length.optional() })
const pixelDisplay = z
  .object({
    leads: z.object({ power: plugEnd.optional(), data: plugEnd.optional() }).optional(),
    version: z.literal(1),
    columns: z.number().int().min(1).max(512),
    rows: z.number().int().min(1).max(256),
    panels: z
      .array(
        z.object({
          id,
          label: name,
          text: z.string().max(48).optional(),
          columns: z.number().int().min(1).max(512),
        }),
      )
      .min(1)
      .max(16),
    materials: z.array(name).min(1).max(16),
    source: webLink,
    note: name.optional(),
    power: name.optional(),
    data: name.optional(),
  })
  .refine(
    (v) =>
      v.columns * v.rows <= 65536 &&
      v.panels.reduce((n, p) => n + p.columns, 0) === v.columns &&
      new Set(v.panels.map((p) => p.id)).size === v.panels.length &&
      new Set(v.materials).size === v.materials.length,
    '点阵尺寸、分区或发光材质列表无效',
  )
const fanHub = z.object({
  adjustment: z
    .object({ owners: bracket.min(1), min: point, max: point, note: name, source: webLink })
    .optional(),
  id,
  label: name,
  owner: id,
  source: webLink,
  note: name.optional(),
  ports: z
    .array(
      plugEnd.extend({
        id,
        label: name,
        slots: bracket.default([]),
        // A factory harness is separate from the optional seats recommended for this port.
        factory: z
          .object({
            slot: id,
            source: webLink,
            grade: z.enum(['observed', 'inferred']),
            via: z.array(point).min(2).max(32).optional(),
          })
          .optional(),
        tach: z.boolean().optional(),
        pins: z.union([z.literal(3), z.literal(4)]).optional(),
        extensionLength: mm.nonnegative().optional(),
        amps: length.optional(),
      }),
    )
    .min(1)
    .max(64),
  control: plugEnd.extend({
    fixed: z.array(point).min(2).max(96).optional(),
    hide: bracket.optional(),
    cores: z.union([z.literal(2), z.literal(3), z.literal(4)]).optional(),
  }),
  power: plugEnd,
  ratedAmps: length.optional(),
  requiresPwmTach: z.boolean().optional(),
  maxOutputWatts: length.optional(),
})
const rigidGuard = z
  .object({
    version: z.literal(1),
    tolerance: mm.min(0.01).max(0.5).optional(),
    coolerCard: z.enum(['check', 'block']).optional(),
    rules: z
      .array(
        z
          .object({
            key: z.enum(['board', 'gpu', 'cooler']),
            title: name,
            owners: bracket.min(1),
            mode: z.enum(['check', 'block']).optional(),
            solids: z
              .array(
                z
                  .object({ owner: id, label: name, min: point, max: point })
                  .refine((o) => o.min.every((v, i) => o.max[i]! > v), '校验区域必须有正厚度'),
              )
              .min(1)
              .max(64)
              .optional(),
          })
          .strict(),
      )
      .max(32),
  })
  .strict()
const rearDirect = z.strictObject({
  at: point,
  along: axis,
  up: axis,
  frontSlots: z.int().min(0).max(16),
  frontCovers: z.array(bracket).max(16).optional(),
  frontLowProfile: z.boolean().optional(),
  frontMaxLength: length.optional(),
})
const dedicatedHardware = z.strictObject({
  ids: z
    .array(id)
    .min(1)
    .max(128)
    .refine((ids) => new Set(ids).size === ids.length, '专用型号重复'),
  label: name,
})
const modelLimits = z.strictObject({
  board: dedicatedHardware.optional(),
  gpu: dedicatedHardware.optional(),
  psu: dedicatedHardware.optional(),
  cooler: dedicatedHardware.optional(),
  maxMemoryHeight: length.optional(),
})
const chassis = z.object({
  modelLimits: modelLimits.optional(),
  rigidGuards: rigidGuard.optional(),
  fanHub: fanHub.optional(),
  frontIO: z.array(frontLead).max(16).optional(),
  fanLeads: z.record(id, fanLead).optional(),
  boardSlides: z
    .array(
      z.object({
        id,
        label: name,
        owners: bracket.min(1),
        axis,
        baseWidth: length,
        travel: length,
        source: webLink,
      }),
    )
    .min(1)
    .max(16)
    .optional(),
  removable: z
    .array(
      z.object({
        id,
        label: name,
        owners: bracket.min(1),
        bays: bracket.min(1),
        cableClearance: z.object({ mount: id, bodyLimit: length }).optional(),
        note: name,
        source: webLink,
      }),
    )
    .max(64)
    .optional(),
  pixelDisplay: pixelDisplay.optional(),
  fanKits: z.array(fanKit).min(1).max(12).optional(),
  storage: storage.optional(),
  routing: wiringSpec.optional(),
  supportSurfaces: z
    .array(
      z
        .object({ label: name, min: point, max: point, magnetic: z.boolean().optional() })
        .refine(
          (s) => s.min[1] === s.max[1] && s.max[0] > s.min[0] && s.max[2] > s.min[2],
          '支撑面必须水平且具有面积',
        ),
    )
    .max(16)
    .optional(),
  keepouts: z
    .array(
      z
        .object({ owner: id, label: name, min: point, max: point })
        .refine((o) => o.min.every((a, i) => a <= o.max[i]!), '占位边界颠倒'),
    )
    .max(1024)
    .optional(),
  assemblyGuide: z.array(guide).max(16).optional(),
  rearOptions: z.array(rearOption).max(12).optional(),
  version: z.literal(1),
  layout: z.enum(CardLayout.values),
  revision: name,
  openFrame: z.boolean().optional(),
  rearHoseSpace: z.strictObject({ floorPoint: point }).optional(),
  sideInnerZ: z
    .object({ positive: mm, negative: mm })
    .refine((s) => s.negative < s.positive, '侧网内平面次序错误')
    .optional(),
  size: z.tuple([length, length, length]),
  center: point,
  formats: z.array(name).min(1),
  maxW: length.optional(),
  trialEnvelope: z.object({ width: length, height: length }).strict().optional(),
  maxH: length.optional(),
  maxAir: length,
  maxGpu: mm.nonnegative(),
  gpuH: mm.nonnegative(),
  gpuD: mm.nonnegative(),
  // Direct PCIe windows in ATX position order. Zero means no opening.
  gpuDepthBySlot: z.array(mm.nonnegative()).min(1).max(16).optional(),
  maxAirWithSideBracket: length.optional(),
  gpuSupport: z.array(name).max(128).default([]),
  psuLengthBasis: z.enum(['reference', 'published', 'measured']).default('reference'),
  maxPsu: mm.nonnegative(),
  power: z.array(name).min(1),
  topRad: mm.nonnegative(),
  rearRad: mm.nonnegative().optional(),
  sideRad: sizes.default([]),
  fanSizes: sizes,
  fanPos: name,
  observedContacts: z
    .array(
      z
        .object({
          key: z.enum(['board', 'psu', 'gpu']),
          id,
          refVersion: z.string().regex(/^\d+\.\d+\.\d+$/),
          when: z
            .record(
              z.string().regex(/^(board|cpu|cooler|gpu|psu)$/),
              z.string().regex(/^[a-zA-Z0-9_.:-]{1,96}@\d+\.\d+\.\d+$/),
            )
            .optional(),
          riserMount: id.optional(),
          label: name,
          text: z.string().trim().min(1).max(1200),
        })
        .strict(),
    )
    .max(128)
    .optional(),
  desc: z.string().max(1200),
  manual: webLink,
  mounts: z.object({
    board: z.object({
      at: point,
      posts: z
        .array(z.object({ id, seat: z.number().int().min(1).max(40) }))
        .min(1)
        .max(40)
        .optional(),
      postTemplate: id.optional(),
      holes: z.array(point).min(3).max(40),
      io: box,
      owner: id.optional(),
      trayZ: mm.optional(),
      trayWindows: z.array(trayWindow).max(128).optional(),
    }),
    gpu: z.union([
      z
        .object({ slots: z.literal(0) })
        .strict()
        .transform(
          (s) =>
            s as typeof s & {
              lowProfile?: never
              firstPosition?: never
              owner?: never
              at?: never
              covers?: never
              riser?: never
              rearDirect?: never
              receiver?: never
              heightWithCable?: never
              obstructions?: never
            },
        ),
      z.object({
        at: point,
        lowProfile: z.boolean().optional(),
        slots: z.number().int().positive(),
        firstPosition: z.number().int().min(1).max(16).optional(),
        owner: id.optional(),
        covers: z.array(bracket).max(24).optional(),
        riser: riser.optional(),
        rearDirect: rearDirect.optional(),
        receiver: receiver.optional(),
        obstructions: z.array(obstruction).max(32).optional(),
        heightWithCable: z
          .object({
            maximum: length,
            source: webLink,
            steps: z.array(z.object({ fanSlots: bracket.min(1), limit: length })).max(32),
          })
          .optional(),
      }),
    ]),
    psu: seat.extend({
      // Signed card travel axis and the inner wall coordinate in the fit frame.
      gpuBay: z
        .strictObject({
          axis: axis.refine((a) => a.filter((v) => v !== 0).length === 1),
          wall: mm,
          divider: id.optional(),
          tolerance: mm.nonnegative(),
        })
        .optional(),
      removeParts: z
        .array(z.strictObject({ model: id, ids: bracket.min(1) }))
        .min(1)
        .max(32)
        .optional(),
      external: z.boolean().optional(),
      positionLabel: name.optional(),
      across: axis,
      fasteners: screws.optional(),
      inspect: bracket.optional(),
      positions: z.array(position).min(1).max(16).optional(),
      ac: acLink.optional(),
    }),
    fans: z.array(fanMount).max(64),
    radiators: z.array(radiatorMount).max(24).optional(),
  }),
  groups: z.object({
    open: bracket.min(1),
    frame: bracket.min(1),
    sideBracket: bracket.default([]),
    rearBracket: bracket.default([]),
    top: bracket.default([]),
    front: bracket.default([]),
    bottom: bracket.default([]),
    power: bracket.default([]),
    back: bracket.default([]),
    looseCable: bracket.default([]),
    accessories: bracket.optional(),
  }),
  notes: z.array(z.string().max(1200)).max(50).default([]),
})
// Each additional option has a complete independent set of datums. Keeping
// the base schema non-recursive prevents an option from embedding a selector.
const turn = z.int().multipleOf(90)
const profile = z.strictObject({
  id: caseProfileId,
  label: name,
  note: name.optional(),
  url: profileUrl.optional(),
  rotation: z.tuple([turn, turn, turn]),
  // A hinged stand can be tilted without rotating the component coordinate system.
  worldRotation: point.optional(),
  hide: bracket,
  moves: z
    .array(
      z.strictObject({
        ids: bracket.min(1),
        translation: point,
        rotation: point.optional(),
      }),
    )
    .max(64)
    .optional(),
  example: exampleSchema.optional(),
  spec: chassis.optional(),
})
const profiles = z.strictObject({
  version: z.literal(1),
  default: caseProfileId,
  options: z.array(profile).min(1).max(24),
})
const edition = z.strictObject({
  id: caseProfileId,
  label: name,
  sku: name,
  url: profileUrl,
  front: caseProfileId,
  finish: z.string().regex(/^[a-z][a-z0-9_-]{0,31}$/),
  base: caseProfileId,
  hide: bracket,
  dimensions: z.tuple([length, length, length]),
  note: name.optional(),
  disabledFans: z.array(id).max(64).optional(),
  maxGpu: length.optional(),
  frontIO: z
    .array(frontLead.extend({ owner: id.optional() }))
    .max(16)
    .optional(),
})
const editions = z.strictObject({
  version: z.literal(1),
  default: caseProfileId,
  options: z.array(edition).min(2).max(48),
})
const registered = chassis.extend({
  rotation: z.tuple([turn, turn, turn]).optional(),
  profiles: profiles.optional(),
  editions: editions.optional(),
})

// Older single-layout work orders allowed extra authoring annotations.
// Never silently strip a mistyped fit rule from a new layout or nested spec.
export type ChassisSpec = z.infer<typeof chassis>
export type RegisteredChassis = z.infer<typeof registered>
export type MountPoint = { at: readonly number[]; owner?: string }
function checkFields(raw: unknown, parsed: unknown, path: string, issues: string[]) {
  if (raw === null || typeof raw !== 'object') return
  const fields: [string, unknown][] = Object.entries(raw)
  for (const [key, v] of fields) {
    const at = path ? path + '.' + key : key
    if (typeof parsed !== 'object' || parsed === null || !Object.hasOwn(parsed, key))
      issues.push(at + ' · 未登记的机箱字段')
    else checkFields(v, (parsed as Record<string, unknown>)[key], at, issues)
  }
}
export function inspectChassis(
  input: unknown,
  p: { components: readonly { id: string }[] },
): { body?: RegisteredChassis; issues: string[] } {
  const { data: body, error } = registered.safeParse(input)
  if (error) return { issues: error.issues.map((x) => '机箱 · ' + x.path.join('.') + ' · ' + x.message) }
  const ids = new Set(p.components.map((c) => c.id))
  const issues = inspectSpec(body, ids)
  if (body.rotation && body.profiles) issues.push('rotation · 多布局机箱应在各布局上登记旋转')
  if (body.editions) {
    const seen = new Set<string>()
    const shells = [
      body,
      ...(body.profiles?.options.map((opt) => opt.spec).filter((spec) => spec !== undefined) || []),
    ]
    const mandatory = new Set(
      shells.flatMap((h) => [h.mounts.board.owner, h.mounts.psu.owner, h.mounts.gpu.owner]),
    )
    const fans = new Set(shells.flatMap((h) => h.mounts.fans.map((f) => f.id)))
    for (const [i, e] of body.editions.options.entries()) {
      const at = 'editions.options.' + i + '.'
      if (seen.has(e.id)) issues.push(at + 'id · 外观标识重复')
      seen.add(e.id)
      if (new Set(e.hide).size !== e.hide.length || e.hide.some((key) => !ids.has(key) || mandatory.has(key)))
        issues.push(at + 'hide · 引用了未知、重复或必需的结构件')
      if (e.disabledFans?.some((key) => !fans.has(key))) issues.push(at + 'disabledFans · 未知风扇位')
    }
    if (!seen.has(body.editions.default)) issues.push('editions.default · 缺少默认外观')
  }
  if (
    body.rotation ||
    body.editions ||
    body.profiles ||
    CardLayout.is(body.layout, CardLayout.BKB) ||
    (input !== null &&
      typeof input === 'object' &&
      'activeProfile' in input &&
      input.activeProfile !== undefined)
  )
    checkFields(input, body, '', issues)
  if (body.profiles) {
    const seen = new Set<string>()
    for (const [i, option] of body.profiles.options.entries()) {
      const path = 'profiles.options.' + i + '.'
      const problem = (key: string, message: string) => issues.push(path + key + ' · ' + message)
      if (seen.has(option.id)) problem('id', '布局标识重复 · ' + option.id)
      seen.add(option.id)
      if (option.example?.caseProfile !== undefined && option.example.caseProfile !== option.id)
        problem('example.caseProfile', '示例指定的是其他布局')
      const primary = option.id === body.profiles.default
      if (primary && option.spec) problem('spec', '默认布局使用顶层基准')
      if (!primary && !option.spec) problem('spec', '非默认布局缺少完整机箱基准')
      if (option.spec)
        for (const issue of inspectSpec(option.spec, ids)) {
          const separator = /^[a-zA-Z]+\./.test(issue) ? '.' : ' · '
          issues.push(path + 'spec' + separator + issue)
        }
      const occupied = new Set<string>()
      const bind = (key: string, owner: string) => {
        if (!ids.has(owner) || occupied.has(owner))
          problem(key, '分件不存在、重复或隐藏与移动冲突 · ' + owner)
        occupied.add(owner)
      }
      const m = (option.spec || body).mounts
      const required = new Set([
        m.board.owner,
        m.psu.owner,
        m.gpu.owner,
        m.gpu.riser?.owner,
        m.gpu.riser?.host.owner,
        ...(m.board.posts || []).map((p) => p.id),
        ...(m.gpu.covers?.flat() || []),
        ...(m.gpu.rearDirect?.frontCovers?.flat() || []),
        ...(m.gpu.riser?.direct?.covers.flat() || []),
        ...m.fans.map((f) => f.owner),
        ...(m.radiators || []).map((r) => r.owner),
      ])
      for (const [n, owner] of option.hide.entries()) {
        bind('hide.' + n, owner)
        if (required.has(owner)) problem('hide.' + n, '不能隐藏本布局的安装件或挡片 · ' + owner)
      }
      for (const [j, move] of (option.moves || []).entries())
        for (const [n, owner] of move.ids.entries()) bind('moves.' + j + '.ids.' + n, owner)
    }
    if (!seen.has(body.profiles.default)) issues.push('profiles.default · 未登记指定的默认布局')
  }
  return { body: issues.length ? undefined : body, issues }
}

function inspectSpec(body: ChassisSpec & Pick<RegisteredChassis, 'editions'>, ids: Set<string>) {
  const { mounts: m, groups: g, size, center } = body,
    issues: string[] = [],
    faces = new Set<string>()
  for (const [group, owners] of Object.entries(g)) {
    if (new Set(owners).size !== owners.length) issues.push('groups.' + group + ' · 拆卸组有重复分件')
    for (const [n, owner] of owners.entries())
      if (!ids.has(owner)) issues.push('groups.' + group + '.' + n + ' · 拆卸组没有对应实体 · ' + owner)
  }
  const verify = (label: string, { at, owner }: MountPoint, path?: string) => {
    const problem = (key: string, message: string) =>
      issues.push((path ? path + '.' + key + ' · ' : '') + label + message)
    if (owner && !ids.has(owner)) problem('owner', ' 缺少安装件 ' + owner)
    if (at.some((v, i) => Math.abs(v - center[i]!) > size[i]! / 2 + 0.1)) problem('at', ' 基准在机身之外')
  }
  const seenContacts = new Set<string>()
  for (const report of body.observedContacts || []) {
    const required = Object.entries(report.when || {}).sort()
    const tag = [report.key, report.id, report.refVersion, report.riserMount, report.label, ...required].join(
      '|',
    )
    if (seenContacts.has(tag)) issues.push('接触复核记录重复 · ' + report.label)
    seenContacts.add(tag)
    if (
      report.riserMount &&
      (body.layout !== 'riser' || !m.gpu.riser?.positions.some((pos) => pos.id === report.riserMount))
    )
      issues.push('接触复核位置不存在 · ' + report.riserMount)
  }
  inspectWiring(body, ids, verify, issues)
  for (const rule of body.rigidGuards?.rules || []) {
    const solids = rule.solids || body.keepouts || []
    for (const owner of rule.owners)
      if (!ids.has(owner) || !solids.some((o) => o.owner === owner))
        issues.push('刚体检查缺少实体或占位 · ' + owner)
    for (const solid of rule.solids || [])
      if (!rule.owners.includes(solid.owner)) issues.push('刚体检查区域归属不匹配 · ' + solid.owner)
  }
  for (const key of ['board', 'gpu', 'psu'] as const) {
    const mount = m[key]
    if (mount.at) verify(key, { at: mount.at, owner: mount.owner }, 'mounts.' + key)
  }
  const dimensions = [body.maxGpu, body.gpuH, body.gpuD]
  if (m.gpu.slots === 0) {
    if (
      body.layout !== 'direct' ||
      dimensions.some(Boolean) ||
      body.gpuSupport.length ||
      body.modelLimits?.gpu
    )
      issues.push('无扩展槽的机箱不能登记独显尺寸、转接座或推荐显卡')
  } else if (dimensions.some((x) => !x)) issues.push('显卡安装尺寸必须大于零')
  const gpuBay = m.psu.gpuBay
  if (gpuBay) {
    const k = gpuBay.axis.findIndex((n) => n !== 0)
    if (m.psu.external || !m.gpu.slots || Math.abs(gpuBay.wall - body.center[k]!) > body.size[k]! / 2)
      issues.push('显卡与电源仓测量需要机内电源位、显卡槽和有效内壁坐标')
    if (gpuBay.divider && !body.keepouts?.some((q) => q.owner === gpuBay.divider))
      issues.push('电源仓隔板需要对应的实体边界')
  }
  if (m.psu.external) {
    if (
      body.maxPsu ||
      body.power.length !== 1 ||
      body.power[0] !== 'DC' ||
      !m.psu.owner ||
      m.psu.positions ||
      m.psu.fasteners ||
      m.psu.removeParts ||
      m.psu.ac ||
      body.modelLimits?.psu
    )
      issues.push('外置直流电源须登记机身输入座，不可同时提供机内电源位')
  } else if (!body.maxPsu || body.power.includes('DC')) issues.push('机内电源位需要有效限长和电源规格')
  if (CardLayout.is(body.layout, CardLayout.BKB)) {
    const issue = rearDirectIssue(m.gpu)
    if (issue) issues.push('mounts.gpu.rearDirect · ' + issue)
    if (m.gpu.rearDirect) verify('mounts.gpu.rearDirect.at', m.gpu.rearDirect)
  } else if (m.gpu.rearDirect) issues.push('mounts.gpu.rearDirect · 只有背面直插布局可使用此基准')
  if (body.layout !== 'riser' && m.gpu.riser) issues.push('mounts.gpu.riser · 非转接布局不能声明转接座')
  if (CardLayout.is(body.layout, CardLayout.RISER)) {
    const r = m.gpu.riser,
      issue = riserIssue(m.gpu)
    if (issue) issues.push('mounts.gpu.riser · ' + issue)
    else if (r && m.gpu.at) {
      verify('转接座', r, 'mounts.gpu.riser')
      verify('转接线主板端', r.host, 'mounts.gpu.riser.host')
      for (const id of r.direct?.covers.flat() || [])
        if (!ids.has(id)) issues.push('后窗引用不存在的挡片 · ' + id)
      for (const cover of r.host.covers || [])
        for (const id of cover.ids) if (!ids.has(id)) issues.push('主板端引用不存在的挡片 · ' + id)
      for (const id of r.folds || [])
        if (!ids.has(id) || !body.keepouts?.some((p) => p.owner === id))
          issues.push('转接排线弯曲分件缺少实体或分段禁区 · ' + id)
      if (r.ribbon) {
        for (const key of [...r.ribbon.stock, ...r.ribbon.paths.map((p) => p.owner)])
          if (!ids.has(key) || !body.keepouts?.some((p) => p.owner === key))
            issues.push('转接排线缺少实体或走线禁区 · ' + key)
      }
      const follow = r.host.follow
      if (follow) {
        for (const key of follow.ids) if (!ids.has(key)) issues.push('主板端引用不存在的转接件 · ' + key)
        for (const d of [follow.min, follow.max])
          verify('转接线行程', { at: r.host.at.map((v, i) => v + follow.axis[i]! * d) })
      }
      for (const pos of r.positions) {
        if (
          (pos.maxGpu !== undefined && pos.maxGpu > body.maxGpu) ||
          (pos.gpuD !== undefined && pos.gpuD > body.gpuD)
        )
          issues.push('转接座档位超过机箱总限值 · ' + pos.label)
        verify(pos.label, { at: r.at.map((x, i) => x + pos.offset[i]!) })
        verify(pos.label + ' · 卡尾', { at: m.gpu.at.map((x, i) => x + pos.offset[i]!) })
        for (const key of [
          ...(pos.show || []),
          ...(pos.hide || []),
          ...(pos.moves || []).flatMap((m) => m.ids),
        ])
          if (!ids.has(key)) issues.push(pos.label + ' 引用了不存在的转接件 · ' + key)
      }
    }
  }
  // A front riser may have its own bank of direct motherboard windows.
  for (const [bank, path] of [
    [m.gpu, 'mounts.gpu'],
    [m.gpu.riser?.direct, 'mounts.gpu.riser.direct'],
  ] as const) {
    if (!bank?.receiver) continue
    const { profile, pitch, out, up, across, windows } = bank.receiver
    const dot = (a: readonly number[], b: readonly number[]) => a.reduce((n, x, i) => n + x * b[i]!, 0)
    if (Math.abs(dot(out, up)) + Math.abs(dot(out, across)) + Math.abs(dot(up, across)) > 1e-4)
      issues.push('PCIe 后窗坐标轴不正交')
    if (Math.abs(pitch - 20.32) > 0.03) issues.push('PCIe 槽距应为 20.32 mm')
    if ((profile === 'low') !== !!bank.lowProfile) issues.push('PCIe 挡板规格与后窗不一致')
    if (windows.length !== bank.slots || (bank === m.gpu && !m.gpu.owner) || !bank.covers)
      issues.push('PCIe 后窗缺少对应槽、实体或挡片')
    // A rear lock shelf can fold outside the rated enclosure. Allow up
    // to one pitch along the outward axis, measured from the opening.
    const verifyLock = (title: string, w: MountPoint, at: number[]) => {
      const depth = dot(
        at.map((v, j) => v - w.at[j]!),
        out,
      )
      const extension = bank === m.gpu ? 0 : Math.min(pitch, Math.max(0, depth))
      verify(title, { at: at.map((v, j) => v - extension * out[j]!) })
    }
    const used = new Set<string>()
    for (const [i, w] of windows.entries()) {
      const title = path + '.receiver.windows.' + i
      verify(title, w)
      verifyLock(title + ' 固定点', w, w.lock.at)
      const { radius, shankRadius, headRadius, bearingAt, bearingZ, screws, axis } = w.lock
      // The scalar bearing plane is meaningful only along the legacy +Z axis.
      if (dot(axis, up) < 0.9999) issues.push(title + '.lock.axis · 固定螺钉应沿后窗上轴')
      if (!bearingAt && (up[2] <= 0.99999 || bearingZ == null))
        issues.push(title + '.lock.bearingAt · 缺少承压点三坐标')
      if (bearingAt) {
        verifyLock(title + '.lock.bearingAt', w, bearingAt)
        if (bearingZ != null && Math.abs(bearingZ - bearingAt[2]) > 0.001)
          issues.push(title + '.lock.bearingZ · 与承压点不一致')
      }
      if (
        screws &&
        (new Set(screws).size !== screws.length || screws.some((k) => !ids.has(k) || !w.cover.includes(k)))
      )
        issues.push(title + '.lock.screws · 螺钉缺失、重复或与挡片不对应')
      if (
        w.position !== i + 1 ||
        w.cover.join() !== bank.covers?.[i]?.join() ||
        w.cover.some((k) => used.has(k))
      )
        issues.push(title + ' 序号或挡片不对应')
      for (const k of w.cover) used.add(k)
      if (
        w.radius * 2 > Math.min(w.width, w.height) ||
        w.width > pitch ||
        w.guide.min.some((x, j) => w.guide.max[j]! <= x)
      )
        issues.push(title + ' 开口或导槽尺寸错误')
      if (shankRadius >= radius || headRadius <= radius) issues.push(title + ' 固定螺钉无法穿入或压紧')
      const first = windows[0]!
      for (const [position, origin] of [
        [w.at, first.at],
        [w.lock.at, first.lock.at],
      ] as const) {
        if (position.some((x, j) => Math.abs(x - origin[j]! - i * across[j]! * pitch) > 0.1))
          issues.push(title + ' 偏离后窗或锁点阵列')
      }
    }
  }
  const usedCovers = new Set<string>()
  const checkCovers = (groups: string[][] | undefined, slots: number, path: string) => {
    if (!groups) return
    if (groups.length !== slots) issues.push(path + ' · 挡片组数与插槽数量不一致')
    for (const [i, row] of groups.entries())
      for (const [j, key] of row.entries()) {
        if (!ids.has(key) || usedCovers.has(key))
          issues.push(path + '.' + i + '.' + j + ' · 挡片分件不存在或重复 · ' + key)
        usedCovers.add(key)
      }
  }
  checkCovers(m.gpu.covers, m.gpu.slots, 'mounts.gpu.covers')
  const front = m.gpu.rearDirect
  if (front) checkCovers(front.frontCovers, front.frontSlots, 'mounts.gpu.rearDirect.frontCovers')
  for (const [i, at] of m.board.holes.entries())
    verify('mounts.board.holes.' + i + ' · 铜柱 ' + (i + 1), { at })
  const posts = m.board.posts || []
  if (
    new Set(posts.map((p) => p.id)).size !== posts.length ||
    new Set(posts.map((p) => p.seat)).size !== posts.length
  )
    issues.push('支柱重复使用分件或孔座')
  for (const [i, p] of posts.entries())
    if (!ids.has(p.id) || p.seat > m.board.holes.length)
      issues.push('mounts.board.posts.' + i + ' · 支柱分件或孔座不存在 · ' + p.id)
  if (m.board.postTemplate && !posts.some((p) => p.id === m.board.postTemplate))
    issues.push('未登记补装支柱模板')
  if (new Set(m.board.holes.map((x) => x.join())).size !== m.board.holes.length)
    issues.push('mounts.board.holes · 支柱点重复')
  if (m.board.trayWindows) {
    const { trayWindows, trayZ } = m.board
    if (trayZ === undefined || !Number.isFinite(trayZ)) issues.push('登记托盘开窗需要托盘内表面 trayZ')
    else if (m.board.holes.some((at) => at[2] <= trayZ)) issues.push('托盘内表面须低于主板支柱承托面')
    if (new Set(trayWindows.map((w) => w.id)).size !== trayWindows.length) issues.push('托盘开窗标识重复')
    if (trayZ !== undefined)
      for (const w of trayWindows) {
        if (w.backZ != null && w.backZ >= trayZ) issues.push('背部限位须位于托盘后方 · ' + w.id)
        verify('开窗下界 · ' + w.id, { at: [...w.min, w.backZ ?? trayZ] })
        verify('开窗上界 · ' + w.id, { at: [...w.max, trayZ] })
      }
  }
  if (Math.abs(m.psu.into.reduce((n, v, i) => n + v * m.psu.across[i]!, 0)) > 1e-4)
    issues.push('电源安装方向与宽度轴不正交')
  if (body.rearHoseSpace && (!body.openFrame || body.sideInnerZ?.negative != null))
    issues.push('水管后方空间仅适用于无后侧板的开放式机架')
  const checkSeat = (s: z.infer<typeof fanMount> | z.infer<typeof radiatorMount>, path: string) => {
    if (
      'installedSpan' in s &&
      s.installedSpan &&
      (!s.pattern ||
        !s.installed?.length ||
        !s.installedThickness ||
        Math.abs(
          s.installedSpan.reduce((v, n, i) => v + n * Math.abs(s.into[i]!), 0) - s.installedThickness,
        ) > 0.01)
    )
      issues.push(path + ' · 专用扇包络必须与原装件及轴向厚度一致')
    if (
      'installedPadDepth' in s &&
      s.installedPadDepth != null &&
      (s.installedThickness === undefined || s.installedPadDepth >= s.installedThickness)
    )
      issues.push(path + ' · 减振垫突出量须小于原装扇厚度')
    if ('bracketReach' in s && s.bracketReach !== undefined) {
      const reach = s.bracketReach
      // A declared external bracket must meet exactly one case wall. Keep
      // the actual rotor and its wire origin outside the chassis envelope.
      const i = s.into.findIndex((x) => Math.abs(x) > 0.99999)
      const wall = s.at.map((x, k) => x + s.into[k]! * reach)
      if (
        i < 0 ||
        Math.abs(wall[i]! - center[i]! + (Math.sign(s.into[i]!) * size[i]!) / 2) > 0.1 ||
        s.maxThickness === undefined ||
        s.maxThickness > s.bracketReach ||
        (s.installedThickness || 0) - (s.installedPadDepth || 0) > s.maxThickness ||
        s.hide?.includes(s.owner) ||
        (g.accessories?.includes(s.owner) && !s.retain?.includes(s.owner))
      )
        issues.push(path + ' · 外架尺寸、方向或固定件不匹配')
      verify(s.label, { at: wall, owner: s.owner }, path)
    } else verify(s.label, s, path)
    const moved = new Set<string>()
    for (const move of s.moves || [])
      for (const k of move.ids) {
        if (moved.has(k) || !ids.has(k) || s.hide?.includes(k))
          issues.push(s.label + ' 引用无效或冲突的滑轨 · ' + k)
        moved.add(k)
      }
    for (const k of [...(s.hide || []), ...(s.retain || [])])
      if (!ids.has(k) || (s.hide?.includes(k) && s.retain?.includes(k)))
        issues.push(s.label + ' 拆装分件冲突 · ' + k)
  }
  for (const [i, f] of m.fans.entries()) {
    checkSeat(f, 'mounts.fans.' + i)
    if (faces.has(f.id)) issues.push('风扇位标识重复 · ' + f.id)
    if (!body.fanSizes.includes(f.size)) issues.push('未登记的风扇尺寸 · ' + f.label)
    for (const key of f.installed || [])
      if (!ids.has(key)) issues.push(f.label + ' 预装风扇分件缺失 · ' + key)
    faces.add(f.id)
  }
  const checkLead = (lead: MountPoint & { fixed?: number[][]; hide?: string[] }, label: string) => {
    if (lead.fixed && lead.fixed.at(-1)?.some((x, i) => Math.abs(x - lead.at[i]!) >= 0.01))
      issues.push(label + ' 固定线段终点与出线口不一致')
    for (const key of lead.hide || []) if (!ids.has(key)) issues.push(label + ' 收纳线分件缺失 · ' + key)
  }
  for (const [i, e] of (body.editions?.options || []).entries()) {
    for (const [j, lead] of (e.frontIO || []).entries()) {
      const label = 'editions.options.' + i + '.frontIO.' + j
      checkLead(lead, label)
      if (lead.owner && (!ids.has(lead.owner) || e.hide.includes(lead.owner)))
        issues.push(label + ' · 固定线根分件缺失或在此套件中被隐藏')
      if (lead.pins && lead.type !== 'panel') issues.push(label + ' · 双针开关只能登记为面板线')
    }
  }
  for (const lead of body.frontIO || []) {
    checkLead(lead, lead.type)
    if (lead.pins && lead.type !== 'panel') issues.push('双针开关只能登记为面板线')
  }
  for (const [key, lead] of Object.entries(body.fanLeads || {})) {
    const seat = m.fans.find((f) => f.id === key)
    if (!seat?.installed?.length || seat.lead) issues.push('预装扇线束缺少对应风扇或重复登记 · ' + key)
    checkLead(lead, key)
  }
  for (const f of m.fans)
    if (f.lead) {
      if (!f.installed?.length) issues.push('预装扇线束缺少对应风扇 · ' + f.id)
      checkLead(f.lead, f.id)
    }
  if (body.fanHub) {
    const hub = body.fanHub
    checkLead(hub.control, hub.label)
    if (hub.requiresPwmTach && hub.ports.filter((p) => p.tach && p.pins === 4).length !== 1)
      issues.push('联动调速需标明唯一的四针测速口')
    const wired = new Set<string>()
    for (const port of hub.ports) {
      const harness = port.factory
      if (!harness) continue
      const seat = m.fans.find((f) => f.id === harness.slot)
      const lead = seat?.lead ?? body.fanLeads?.[harness.slot]
      if (!seat?.installed?.length || !lead || lead.chain || !port.up || wired.has(harness.slot))
        issues.push('集线器预接须对应唯一的独立原装扇、线束和有方向的端口 · ' + port.label)
      if ((port.pins === 3 && lead?.pins !== 3) || (port.tach && hub.requiresPwmTach && lead?.pins !== 4))
        issues.push('集线器预接风扇针数不符合端口要求 · ' + port.label)
      wired.add(harness.slot)
    }
    if (hub.adjustment) {
      const { owners, min, max } = hub.adjustment
      if (
        !owners.includes(hub.owner) ||
        owners.some((id) => !ids.has(id)) ||
        new Set(owners).size !== owners.length
      )
        issues.push('集线器移动组需要引用主体且分件不得缺失或重复')
      if (min.some((v, i) => v > 0 || max[i]! < 0 || max[i]! - v > body.size[i]!))
        issues.push('集线器移动范围须包含初始位置且在机箱尺寸内')
    }
    for (const end of [...hub.ports, hub.control, hub.power])
      if (end.up && Math.abs(end.axis.reduce((s, n, i) => s + n * end.up![i]!, 0)) > 1e-4)
        issues.push('集线器插头导向需与出线轴垂直')
    if (!ids.has(hub.owner)) issues.push('缺少风扇集线器实体')
    if (new Set(hub.ports.map((p) => p.id)).size !== hub.ports.length) issues.push('集线器出口编号重复')
    for (const p of hub.ports)
      if (p.slots.some((k) => !faces.has(k))) issues.push('集线器引用未知风扇位 · ' + p.label)
  }
  const kitIds = new Set<string>()
  for (const k of body.fanKits || []) {
    if (kitIds.has(k.id)) issues.push('风扇套装标识重复 · ' + k.id)
    kitIds.add(k.id)
    const used = new Set<string>()
    for (const row of k.items) {
      if (!faces.has(row.slot) || used.has(row.slot))
        issues.push(k.label + ' 风扇位不存在或重复 · ' + row.slot)
      used.add(row.slot)
    }
  }
  const rails = new Set<string>()
  for (const [index, rail] of (m.radiators || []).entries()) {
    checkSeat(rail, 'mounts.radiators.' + index)
    const step = rail.stepClearance
    if (
      step &&
      (rail.maxLength === undefined ||
        step.above >= rail.maxLength ||
        rail.limit === undefined ||
        step.minFan >= rail.limit ||
        rail.sandwich)
    )
      issues.push(rail.label + ' 冷排避让台阶与安装范围不符')
    for (const [i, step] of (rail.stackSteps || []).entries()) {
      if (i && step.limit <= rail.stackSteps![i - 1]!.limit) issues.push(rail.label + ' 厚度分档须从薄到厚')
      const moved = new Set<string>()
      for (const move of step.moves)
        for (const k of move.ids) {
          if (
            !ids.has(k) ||
            moved.has(k) ||
            rail.hide?.includes(k) ||
            rail.moves?.some((m) => m.ids.includes(k)) ||
            k === rail.owner
          )
            issues.push(rail.label + ' 随动件缺失、重复或与当前安装面冲突 · ' + k)
          moved.add(k)
        }
    }
    if (
      rail.clamp &&
      (rail.clamp.min > rail.clamp.max ||
        rail.carrier ||
        rail.sandwich ||
        !rail.maxLength ||
        !rail.maxWidth ||
        !rail.limit ||
        rail.limit < rail.clamp.min)
    )
      issues.push(rail.label + ' 弹簧夹具需独立登记总厚范围、长宽及安装限深')
    if (rail.carrier) {
      const { slots, stops, inspect } = rail.carrier
      if (rail.carrier.throughFans && (rail.sandwich || rail.stackSteps || rail.stepClearance))
        issues.push(rail.label + ' 风扇穿装不能叠加夹层或阶梯安装面')
      if (rail.carrier.requiredBanks?.some((i) => i >= rail.fanIds.length))
        issues.push(rail.label + ' 支承位置超出已登记的风扇数量')
      const locs = slots.map((q) => q.at.join())
      if (new Set(locs).size !== locs.length) issues.push(rail.label + ' 接收槽中心重复')
      for (const item of [...slots, ...(stops || [])])
        if (!ids.has(item.owner) || rail.hide?.includes(item.owner))
          issues.push(rail.label + ' 接收槽或止挡无实体 · ' + item.owner)
      for (const key of inspect) if (!ids.has(key)) issues.push(rail.label + ' 查看附件缺失 · ' + key)
    }
    if (rails.has(rail.id)) issues.push('冷排安装位重复 · ' + rail.id)
    rails.add(rail.id)
    if (Math.abs(rail.into.reduce((v, x, i) => v + x * rail.along[i]!, 0)) > 1e-4)
      issues.push(rail.label + ' 长度轴与安装面法向不正交')
    if (rail.fanIds.some((key) => !faces.has(key))) issues.push(rail.label + ' 引用了未登记风扇位')
  }
  for (const solid of body.keepouts || [])
    if (!ids.has(solid.owner)) issues.push('布线避让区域缺少实体 · ' + solid.owner)
  for (const key of m.psu.inspect || []) if (!ids.has(key)) issues.push('支架视图缺少实体 · ' + key)
  const positions = new Set<string>()
  if (m.psu.ac && !ids.has(m.psu.ac.plug)) issues.push('未找到延长线末端插头')
  for (const o of m.psu.positions || []) {
    if (positions.has(o.id)) issues.push('电源架方案标识重复 · ' + o.id)
    positions.add(o.id)
    verify(o.label, { at: m.psu.at.map((v, i) => v + o.offset[i]!) })
    const side = o.across || m.psu.across
    if (Math.abs((o.into || m.psu.into).reduce((n, v, i) => n + v * side[i]!, 0)) > 1e-4)
      issues.push(o.label + ' 安装方向与宽度轴不正交')
    const moved = new Set<string>()
    for (const key of [...(o.move || []), ...(o.moves || []).flatMap((a) => a.ids), ...(o.hide || [])]) {
      if (!ids.has(key) || moved.has(key)) issues.push(o.label + ' 安装件未知或重复 · ' + key)
      moved.add(key)
    }
    for (const key of o.show || [])
      if (!ids.has(key) || o.hide?.includes(key)) issues.push(o.label + ' 选装件不可用 · ' + key)
    const limited = new Set<string>()
    for (const limit of o.radiatorLimits || [])
      for (const key of limit.ids) {
        if (!rails.has(key) || limited.has(key)) issues.push(o.label + ' 冷排净空引用了未知或重复的安装位')
        limited.add(key)
      }
    if (o.blocks?.some((key) => !faces.has(key) && !rails.has(key))) issues.push(o.label + ' 未知的互斥孔位')
  }
  if (m.psu.ac?.mounts?.some((id) => !positions.has(id))) issues.push('延长线引用了未知电源挂位')
  const bayIds = new Set<string>(),
    stackIds = new Set<string>()
  for (const bay of body.storage?.bays || []) {
    if (bayIds.has(bay.id)) issues.push('机箱盘位重复 · ' + bay.id)
    bayIds.add(bay.id)
    if (bay.stack != null || bay.order != null) {
      const rung = bay.stack + '/' + bay.order
      if (
        !bay.stack ||
        bay.order == null ||
        !DriveSize.has(bay.formats, DriveSize.D525) ||
        stackIds.has(rung)
      )
        issues.push('光驱位列编号缺失或重复 · ' + bay.id)
      stackIds.add(rung)
    }
    if (
      (bay.bridge === 'removable' && !bay.bridgeParts?.length) ||
      (bay.bridge !== 'removable' && bay.bridgeParts?.length) ||
      bay.bridgeParts?.some((k) => !ids.has(k))
    )
      issues.push('光驱位隔板与可拆分件不符 · ' + bay.id)
    if (bay.owner && !ids.has(bay.owner)) issues.push('盘架没有实体 · ' + bay.id)
    if (bay.rails?.some((k) => !rails.has(k))) issues.push('盘位引用的冷排位置不存在 · ' + bay.id)
    if (bay.fanSlots?.some((k) => !faces.has(k))) issues.push('盘位引用的风扇位置不存在 · ' + bay.id)
    for (const [format, base] of Object.entries(bay.placements || {})) {
      verify(bay.label, base)
      if (Math.abs(base.normal.reduce((n, v, i) => n + v * base.along[i]!, 0)) > 1e-4)
        issues.push(bay.label + ' 底面与宽度轴不正交')
      if (
        !DriveSize.has(bay.formats, format) ||
        [...base.hide, ...base.show].some((id) => !ids.has(id)) ||
        base.show.some((k) => base.hide.includes(k))
      )
        issues.push(bay.label + ' 没有对应的盘架或安装格式 · ' + format)
    }
    const occupied = new Set<string>()
    for (const o of bay.donors || []) {
      if (
        o.factors &&
        (new Set(o.factors.map(PsuForm.of)).size !== o.factors.length ||
          o.factors.some((f) => !PsuForm.has(body.power, f)))
      )
        issues.push(bay.label + ' 盘架要求的电源规格未知或重复')
      for (const k of o.psuMount) {
        if (!positions.has(k) || occupied.has(k)) issues.push('盘架调配引用的挂位无效或重复 · ' + k)
        const mount = m.psu.positions?.find((p) => p.id === k)
        if (
          (mount?.factors && o.factors && !o.factors.some((f) => PsuForm.has(mount.factors, f))) ||
          (mount?.depth && o.maxPsuDepth !== undefined && o.maxPsuDepth < mount.depth[0])
        )
          issues.push(bay.label + ' 盘架的电源条件与挂位不相容 · ' + k)
        occupied.add(k)
      }
      if (o.hide.some((k) => !ids.has(k)) || o.fanSlots.some((k) => !faces.has(k)))
        issues.push(bay.label + ' 调用的支架或风扇位不存在')
    }
  }
  for (const bay of body.storage?.bays || [])
    if (
      bay.excludes?.some((id) => !bayIds.has(id) || id === bay.id) ||
      new Set(bay.excludes).size !== (bay.excludes?.length || 0)
    )
      issues.push('互斥盘位引用无效或重复 · ' + bay.id)
  const optionalIds = new Set<string>(),
    optionalOwners = new Set<string>()
  for (const item of body.removable || []) {
    if (
      optionalIds.has(item.id) ||
      (item.cableClearance && !m.psu?.positions?.some((p) => p.id === item.cableClearance?.mount)) ||
      item.bays.some((k) => !bayIds.has(k)) ||
      new Set(item.bays).size !== item.bays.length
    )
      issues.push('可拆件标识或引用盘位无效 · ' + item.label)
    optionalIds.add(item.id)
    for (const k of item.owners) {
      if (!ids.has(k) || optionalOwners.has(k)) issues.push('可拆件引用未知或重复实体 · ' + k)
      optionalOwners.add(k)
    }
    for (const bay of body.storage?.bays || [])
      if (bay.owner && item.owners.includes(bay.owner) && !item.bays.includes(bay.id))
        issues.push('可拆件缺少受影响的盘位 · ' + bay.id)
  }
  const slideOwners = new Set([
    ...optionalOwners,
    ...(m.gpu.riser?.host.follow?.ids || []),
    ...(m.gpu.riser?.host.covers || []).flatMap((x) => x.ids),
    ...(body.fanHub?.adjustment?.owners || []),
    ...(m.gpu.riser?.positions || []).flatMap((p) => (p.moves || []).flatMap((x) => x.ids)),
    ...(m.psu.positions || []).flatMap((p) => (p.moves || []).flatMap((x) => x.ids)),
    ...(m.fans || []).flatMap((s) => s.installed || []),
  ])
  for (const slide of body.boardSlides || []) {
    if (optionalIds.has(slide.id)) issues.push('滑轨标识重复 · ' + slide.id)
    optionalIds.add(slide.id)
    if (!body.keepouts?.some((k) => slide.owners.includes(k.owner)))
      issues.push('滑轨缺少随动占位 · ' + slide.label)
    for (const key of slide.owners) {
      if (!ids.has(key) || slideOwners.has(key)) issues.push('滑轨引用未知或冲突实体 · ' + key)
      slideOwners.add(key)
    }
  }
  const limits = new Set<string>(),
    removable = new Set<string>()
  const cable = m.gpu.heightWithCable
  if (cable)
    for (const step of cable.steps) {
      if (
        step.limit > cable.maximum ||
        step.fanSlots.some((id) => !faces.has(id)) ||
        new Set(step.fanSlots).size !== step.fanSlots.length
      )
        issues.push('显卡含线限高超出上限或引用了未知、重复的风扇位')
    }
  for (const o of m.gpu.obstructions || []) {
    if (limits.has(o.id)) issues.push('显卡限位标识重复 · ' + o.id)
    limits.add(o.id)
    if ((o.length !== undefined && o.length > body.maxGpu) || (o.width !== undefined && o.width > body.gpuH))
      issues.push('限位尺寸超过机箱上限 · ' + o.label)
    for (const key of o.owners) {
      if (!ids.has(key) || removable.has(key)) issues.push('显卡限位分件未知或重复 · ' + key)
      removable.add(key)
    }
    if (o.bays?.some((k) => !bayIds.has(k)) || (o.bays && new Set(o.bays).size !== o.bays.length))
      issues.push('显卡限位的盘位未知或重复 · ' + o.label)
    for (const bay of body.storage?.bays || []) {
      if (
        [bay.owner, ...Object.values(bay.placements || {}).map((p) => p.owner)].some(
          (k) => k !== undefined && o.owners.includes(k),
        ) &&
        !o.bays?.includes(bay.id)
      )
        issues.push(o.label + ' 拆下后未登记失效盘位 · ' + bay.id)
    }
  }
  const choices = new Set<string>()
  for (const option of body.rearOptions || []) {
    if (choices.has(option.id)) issues.push('后架方案标识重复 · ' + option.id)
    choices.add(option.id)
    const moved = new Set<string>()
    for (const move of option.moves)
      for (const key of move.ids) {
        if (!g.rearBracket.includes(key) || moved.has(key)) issues.push('后架分件归属或重复位移 · ' + key)
        moved.add(key)
      }
    for (const fan of option.fans) {
      verify(fan.label, fan)
      const base = m.fans.find((o) => o.id === fan.id)
      if (!base || base.owner !== fan.owner || base.size !== fan.size || !moved.has(fan.owner))
        issues.push('后架风扇位与安装件不匹配 · ' + fan.id)
    }
  }
  for (const n of body.fanSizes)
    if (!m.fans.some((f) => f.size === n)) issues.push('缺少 ' + n + ' mm 风扇定位')
  return issues
}
