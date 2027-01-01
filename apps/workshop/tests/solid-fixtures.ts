import type { TestContext } from 'node:test'
import type { FactoryPlan, FactoryFamily, Pattern, SolidInput } from '../engine/production/types.ts'
import { testLibrary } from './support.ts'

// Solid generators normally receive the whole verified production plan. These
// small fixtures exercise one generator at a time against an isolated store.
export function sampleSolid(
  t: TestContext,
  design: string,
  changes: Partial<FactoryFamily> = {},
  layout: Partial<FactoryPlan> = {},
  pattern: Partial<Pattern> = {},
): SolidInput {
  const lib = testLibrary(t, 'solid')
  const basis = { source: 'drawing', detail: 'Synthetic calibration only' }
  const f: FactoryFamily = {
    id: 'body',
    name: 'Sample',
    kind: 'base',
    material: 'aluminium',
    scope: 'product',
    group: 'other',
    mount: 'other',
    size: [1, 1, 1],
    footprint: 'sample',
    tolerance: [0.08, 0.08, 0.12],
    evidence: [basis],
    ...changes,
  }
  const p: Pattern = {
    family: f.id,
    rev: 1,
    design,
    reason: 'Synthetic calibration only',
    version: '1.0.0',
    artwork: false,
    ...pattern,
  }
  const plan: FactoryPlan = {
    format: 'PartScope/assembly/2',
    id: 'sample',
    sku: 'test',
    variant: 'test',
    scope: 'calibration only',
    base: 'body',
    thickness: 1,
    size: [1, 1],
    basis,
    frontPhoto: 'front',
    backPhoto: 'back',
    sources: [],
    families: [f],
    parts: [],
    areas: [],
    phases: ['body'],
    gauges: [],
    zones: [],
    missing: [],
    microscopy: [],
    ...layout,
  }
  return {
    lib,
    f,
    p,
    ctx: {
      plan,
      family: new Map([[f.id, f]]),
      parts: new Map(),
      areas: new Map(),
      counts: new Map(),
      align: {},
      residuals: [],
      origin: new Map(),
      sourceStamp: 'fixture',
    },
  }
}
