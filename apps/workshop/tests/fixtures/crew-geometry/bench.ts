import { FixtureTools, sampleJob, sampleOrder } from '../../crew-fixtures.ts'
import type { Demo } from '../../support.ts'
import { required } from '../../assertions.ts'
import type { Project, FramePart } from '../../../engine/project-types.ts'
import type { Library } from '../../../engine/library.ts'
import { geometryTools } from '../../../engine/crew/geometry/index.ts'
import { createShape, preview, register } from '../../../engine/stock/registry.ts'
import { z } from 'zod'
import assert from 'node:assert/strict'
export function harness(
  t: Demo,
  role: string,
  frame: (bytes: Buffer, parts: FramePart[], label?: string) => unknown = () =>
    assert.fail('Only push may publish'),
) {
  const registry = new FixtureTools()
  geometryTools(
    sampleJob(t.lib, t.id, role, {
      change: t.edit,
      frame: async (...args) => frame(...args),
      order: sampleOrder(t.id, { query: 'PS-04' }),
      tool: registry.strict,
    }),
  )
  const stamp = z.object({ stamp: z.string() })
  const edits = stamp.extend({
    issues: z.array(z.string()),
    metrics: z.object({
      library: z.number(),
      defined: z.number(),
      overprints: z.number(),
      geometryImported: z.boolean(),
    }),
  })
  const location = z.object({ x: z.number(), y: z.number(), w: z.number(), h: z.number() })
  const row = z.object({
    px: z.array(z.number()),
    mm: z.array(z.number()),
    pins: z.number(),
    status: z.string(),
    crop: z.array(z.number()),
    ref: z.string(),
    side: z.string(),
  })
  return {
    has: (name: string) => registry.handlers.has(name),
    geometry_state: registry.method('geometry_state', stamp),
    geometry_project: registry.method('geometry_project', z.object({ boxes: z.array(location) })),
    geometry_photo: registry.method('geometry_photo', z.object({ image: z.instanceof(Buffer) })),
    geometry_scan: registry.method('geometry_scan', z.object({ candidates: z.array(z.unknown()) })),
    geometry_sites: registry.method('geometry_sites', z.object({ sites: z.array(row) })),
    geometry_reconcile: registry.method('geometry_reconcile', edits),
    geometry_annotate: registry.method('geometry_annotate', edits),
    geometry_candidates: registry.method(
      'geometry_candidates',
      z.object({
        items: z.array(
          z.object({
            matches: z.array(z.object({ key: z.string() })),
          }),
        ),
      }),
    ),
    geometry_lock: registry.method('geometry_lock', edits),
    geometry_define: registry.method('geometry_define', edits),
    geometry_surface: registry.method(
      'geometry_surface',
      stamp.extend({
        points: z.array(
          z.object({
            z: z.number().nullable(),
            textAt: z.array(z.number()).nullish(),
          }),
        ),
      }),
    ),
    geometry_push: registry.method(
      'geometry_push',
      stamp.extend({
        image: z.instanceof(Buffer),
        warnings: z.array(z.unknown()),
        metrics: z.object({
          contacts: z.number(),
          rays: z.number(),
          overprints: z.number(),
          printed: z.number(),
          library: z.number(),
        }),
      }),
    ),
    geometry_commit: registry.method(
      'geometry_commit',
      stamp.extend({ asset: z.string(), ok: z.boolean(), issues: z.array(z.string()) }),
    ),
  }
}
export const pixelBox = ({
  x,
  y,
  w,
  h,
  side,
}: {
  x: number
  y: number
  w: number
  h: number
  side?: string
}): [number, number, number, number] => [
  ((side === 'back' ? 88 - x : x) + 6 - w / 2) * 18,
  (5 + y - h / 2) * 18,
  18 * w,
  18 * h,
]
export function sites(doc: Project) {
  const source = (view: string) => required(doc.sources.find((s) => s.view === view)).id
  return {
    parts: doc.bom.parts.map((p) => ({
      id: p.id,
      name: p.name,
      kind: p.kind,
      material: p.material,
      side: p.side,
      z: p.z,
      d: p.d,
      detail: p.detail,
      box: pixelBox(p),
      source: source(p.side === 'back' ? 'back' : p.id === 'HS1' ? 'front' : 'bare'),
      level: 'verified',
      ...(p.id === 'HS1' ? { marking: 'PS04' } : {}),
    })),
    zones: doc.bom.zones.map((q) => ({
      id: q.id,
      name: q.name,
      kind: q.kind,
      z: q.z,
      d: q.d,
      box: pixelBox({ ...q, w: required(q.r) * 2, h: required(q.r) * 2 }),
      source: source('front'),
      allowed: q.allowed,
      detail: q.reason,
    })),
  }
}
export async function common(lib: Library) {
  const session = 'crew-geometry-test'
  const d = await createShape(lib, session, {
    id: 'crew-c26',
    params: { kind: 'passive', family: 'capacitor', width: 2.6, depth: 1.4, height: 1.08 },
  })
  await preview(lib, session, d.ticket)
  return register(lib, session, {
    ticket: d.ticket,
    expected: d.model,
    review: 'PS-04 校验夹具的实物尺寸、引脚数量与端面',
  })
}
export function custom(owner: string, segments: unknown) {
  return { owner, segments, note: '合成夹具的机械校验截面与开孔' }
}
export function baseGroup(doc: Project) {
  return custom('PCB', [
    {
      type: 'plate',
      corner: 1.5,
      bevel: 0.06,
      finish: { texture: 'matte' },
      holes: doc.bom.zones.map((q) => ({ kind: 'zone', zone: q.id, clearance: 0.11 })),
    },
  ])
}
export function mockDesign(doc: Project) {
  const hs = sites(doc).parts.find((q) => q.id === 'HS1')
  const header = (owner: string, w: number, h: number, d: number, nx: number) =>
    custom(owner, [
      { type: 'box', size: [w, h, d - 1.2], at: [0, 0, -0.4], bevel: 0.08 },
      ...Array.from({ length: nx }, (_, i) => [
        {
          type: 'box',
          size: [0.8, 0.8, 1],
          at: [(i - (nx - 1) / 2) * 4, -7.35, (d - 1) / 2],
          bevel: 0.04,
          material: 'gold',
          repeat: { count: 8, step: [0, 2.1, 0] },
        },
        {
          type: 'box',
          size: [1.05, 1.05, 0.2],
          at: [(i - (nx - 1) / 2) * 4, -7.35, -d / 2 + 0.1],
          bevel: 0.025,
          material: 'tin',
          repeat: { count: 8, step: [0, 2.1, 0] },
        },
      ]).flat(),
    ])
  const gullWing = (x: number, n: number, pitch: number, span: number, level: number, vertical: boolean) =>
    [-1, 1].map((side) => {
      const offset = (-(n - 1) * pitch) / 2
      return {
        type: 'box',
        material: 'tin',
        bevel: 0.02,
        at: vertical ? [offset, side * x, level] : [side * x, offset, level],
        size: vertical ? [0.43, span, 0.18] : [span, 0.43, 0.18],
        repeat: { count: n, step: vertical ? [pitch, 0, 0] : [0, pitch, 0] },
      }
    })
  assert.ok(hs != null)
  return [
    custom('HS1', [
      { type: 'box', size: [21, 21, 1], at: [0, 0, -2.5], bevel: 0.05, finish: { texture: 'brushed' } },
      {
        type: 'box',
        size: [0.66, 20.45, 5],
        at: [-9.52, 0, 0.5],
        repeat: { step: [1.36, 0, 0], count: 15 },
        bevel: 0.05,
      },
      {
        type: 'text',
        size: [0.55, 2, 0.005],
        at: [0, 0, 3.005],
        text: { label: 'PS04', source: hs.source, box: hs.box, ink: '#eeeeee' },
      },
    ]),
    custom('U1', [
      { type: 'box', size: [14.22, 14.22, 1.32], at: [0, 0, 0.09], bevel: 0.1 },
      ...gullWing(7.55, 16, 0.86, 0.9, -0.66, false),
      ...gullWing(7.55, 16, 0.86, 0.9, -0.66, true),
    ]),
    custom('U2', [
      { type: 'box', size: [7.1, 7, 1.12], at: [0, 0, 0.09], bevel: 0.08 },
      ...gullWing(4, 8, 0.75, 1, -0.56, false),
    ]),
    header('J1', 10, 23, 6.2, 2),
    header('J2', 7, 20, 3.5, 1),
  ]
}
