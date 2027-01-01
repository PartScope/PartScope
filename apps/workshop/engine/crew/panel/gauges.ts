import type { AccessWindow } from '../../../pcb/corridors.ts'
import type { Project } from '../../project-types.ts'
// Only fixed modules from the workshop installation are used. None of
// these paths are derived from the worker's files or product metadata.
import { checkCorridors } from '../../../pcb/corridors.ts'
import { gaugeDimm } from '../../../pcb/dimm-slot.ts'
import { ice, edition, memories, expansion, M2 } from './datum.ts'
import { readHeader } from '../../glb.ts'
import { need, requireValue, hash } from '../../util.ts'
import { iceWindows, iceRemovals } from './ice-windows.ts'
import { seatingFor, mounting } from '../../mounted.ts'
import { detachable, measureCartridge, checkCovers, coverCanLift } from './mate.ts'

const windows: AccessWindow[] = [],
  drops: Record<string, number> = {}
for (const [i, [x, y]] of edition.holes.entries()) {
  for (const [name, r, low, high] of [
    ['bore', 1.741, -12, 78],
    ['post', 3.077, -12, -edition.thick - 0.12],
    ['tool', 3.294, 0.131, 78],
  ] as const) {
    const remove =
      name === 'post' ? ['BACKPLATE'] : name === 'tool' ? ['IO_COVER', 'PCH_COVER', 'M2_COVER'] : []
    windows.push({
      id: 'ATX' + (i + 1) + '-' + name,
      x,
      y,
      r,
      min: [x - r, y - r, low],
      max: [x + r, y + r, high],
      remove,
    })
  }
}
function slot(connector: string, id: string, min: number[], max: number[], remove: string[] = []) {
  windows.push({ connector, id, min, max, remove })
}
for (const { id, x, y } of memories) slot(id, id, [x - 3.125, y - 66.671, 10.8], [x + 3.125, y + 66.671, 68])
for (const { id, x, y, len } of expansion) {
  slot(id, id, [x - 2.2, y - 5.999, 10.83], [x + len + 5.5, y + 5.999, 72])
  slot(id, id + '-bracket', [0.1, y - 3.701, 14.425], [x + len + 6, y + 3.701, 73])
}
for (const { id, x, y, sizes } of M2) {
  const support = id + '_FIX'
  for (const k of sizes)
    slot(
      id,
      id + '-22' + k,
      [x + 3.241, y - 11, 3.024],
      [x + k, y + 11, 45],
      ['M2_COVER', 'PCH_COVER', support],
    )
  drops[support] = 0.075
}
// Only upper covers can be removed to install a module. A backplate or
// other backing may never obstruct the threaded body or the standoff.
drops.IO_COVER = 0.125
drops.M2_COVER = 4.09
drops.PCH_COVER = 4.09
interface Fixture {
  dimensions: typeof ice | typeof edition
  access: AccessWindow[]
  minimumNodes: number
  limits: Record<string, number>
  slots: Parameters<typeof gaugeDimm>[1]['slots']
}
const fixtures: Record<string, Fixture> = {
  'tachyon-ice': {
    dimensions: ice,
    access: iceWindows,
    minimumNodes: 90,
    limits: iceRemovals,
    slots: ice.dimms.map(([s, y]) => ({ id: 'DDR5_' + s, x: 134.49, y })),
  },
  'edition-20': { dimensions: edition, access: windows, minimumNodes: 45, limits: drops, slots: memories },
}
export function panelGaugeVersion(id: string) {
  const {
    dimensions: { ww, hh, dd, L, T, zShift },
    slots,
    limits,
    access,
    minimumNodes,
  } = requireValue(fixtures[id], 'Missing panel fixture')
  const extra = seatingFor(id) ? { fitted: seatingFor(id), detachable, test: 'removable-card/1' } : {}
  return hash({
    method: 'panel-physical/1',
    ww,
    hh,
    dd,
    L,
    T,
    zShift,
    slots,
    limits,
    access,
    minimumNodes,
    ...extra,
  })
}
export function checkStructure(doc: Project, bytes: Buffer) {
  const f = requireValue(fixtures[doc.id], '无此板型的实物回验量规')
  const { ww, hh, dd, L, T, holes } = f.dimensions
  const { identity: d, bom } = doc
  if (seatingFor(doc.id)) {
    const fit = mounting(doc.id, bom.parts)
    need(
      fit?.pose === 'mounted',
      (fit && 'reason' in fit && fit.reason) || '默认装配必须提供完整的 DIMM.2 竖插扩展卡',
    )
  }
  need(ww === d.width && hh === d.height && dd === d.depth, '实物包络与主库量规基准不符')
  const { desc: g } = readHeader(bytes)
  need(
    g.nodes &&
      g.scenes?.length === 1 &&
      g.scenes[0]?.nodes &&
      g.scenes[0].nodes.length === g.nodes.length &&
      new Set(g.scenes[0].nodes).size === g.nodes.length,
    '板卡验收要求单层静态实体',
  )
  const owners = new Set(bom.parts.filter((p) => p.physical).map((p) => p.id))
  need(owners.size === g.nodes.length && owners.has('PCB'), '每个可见实体须独立申报并进入检查')
  const nodes = new Set(g.scenes[0].nodes)
  for (const [i, n] of g.nodes.entries()) {
    const id = (typeof n.extras?.partscopeId === 'string' && n.extras.partscopeId) || n.name
    need(
      id &&
        nodes.has(i) &&
        owners.delete(id) &&
        id === n.name &&
        !['constructor', '__proto__', 'prototype'].includes(id),
      '节点与登记部件不符 ' + id,
    )
    need(
      !n.children?.length &&
        !n.matrix &&
        !n.rotation &&
        !n.scale &&
        n.translation?.length === 3 &&
        n.translation.every(Number.isFinite),
      '节点姿态须烘焙至实体坐标 ' + id,
    )
    const mesh = n.mesh !== undefined ? g.meshes?.[n.mesh] : undefined
    need(mesh?.primitives?.length, '缺少网格 ' + id)
    for (const p of mesh.primitives) {
      need(p.attributes.POSITION !== undefined && p.indices !== undefined, 'Missing geometry accessors')
      const a = g.accessors?.[p.attributes.POSITION],
        ix = g.accessors?.[p.indices]
      need(
        a?.type === 'VEC3' &&
          a.componentType === 5126 &&
          a.min?.length === 3 &&
          a.max?.length === 3 &&
          ix?.type === 'SCALAR' &&
          [5123, 5125].includes(ix.componentType) &&
          a.bufferView != null &&
          ix.bufferView != null &&
          g.bufferViews?.[a.bufferView] &&
          g.bufferViews[ix.bufferView] &&
          !g.bufferViews[a.bufferView]!.byteStride &&
          !g.bufferViews[ix.bufferView]!.byteStride,
        '量规要求标准连续位置及三角索引 ' + id,
      )
    }
  }
  for (const [x, y] of holes) {
    need(
      bom.zones.some((z) => z.kind === 'bore' && z.r >= 1.74 && Math.hypot(z.x - L - x, z.y - T - y) < 0.06),
      '缺失或偏离 ATX 安装孔 ' + x + ', ' + y,
    )
  }
}
export function measurePanel(doc: Project, bytes: Buffer) {
  checkStructure(doc, bytes)
  const { dimensions, slots, access, minimumNodes, limits } = requireValue(
    fixtures[doc.id],
    'Missing panel fixture',
  )
  const fitted = !!seatingFor(doc.id)
  const result = checkCorridors(bytes, {
    dimensions,
    access,
    minimumNodes,
    removed: (q, id, tri) =>
      (fitted && coverCanLift(q, id, tri)) ||
      (q.remove?.includes(id) && Object.hasOwn(limits, id) && tri.every((t) => t[2] > limits[id]!)),
  })
  const failures = result.report.filter((v) => Object.keys(v.hits).length)
  need(
    result.pass,
    '检出实体遮挡 ' +
      failures
        .slice(0, 7)
        .map((q) => q.id + ' × ' + Object.keys(q.hits).join('/'))
        .join('，'),
  )
  const dimm = gaugeDimm(bytes, { dimensions, slots })
  const extra = fitted
    ? { mount: measureCartridge(doc, bytes), covers: checkCovers(doc, bytes, result.report) }
    : {}
  return {
    version: panelGaugeVersion(doc.id),
    windows: result.report.length,
    ...extra,
    mountingHoles: dimensions.holes.length,
    parts: result.parts,
    dimm,
    serviceSteps: result.report.filter((p) => Object.keys(p.removedForInstall).length).length,
    observation: hash(result.report),
  }
}
