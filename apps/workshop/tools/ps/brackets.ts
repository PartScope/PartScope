import type { MeasuredCardBracket, ModelData, RigFields, Triple } from '@partscope/fit/types'
import { readJSON } from './common.ts'
import { at } from '../../engine/coordinates.ts'
interface BracketSpec extends Omit<MeasuredCardBracket, 'url'> {
  file: string
  units: string
  baseSHA256: string
  sha256: string
}
// Optional interchangeable metalwork, in the same fixture as product.glb.
// Each plate belongs to one measured body revision, never to an entire brand.
import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { readHeader } from '../../engine/glb.ts'
import { need } from '../../engine/util.ts'

const hash = (b: Buffer) => createHash('sha256').update(b).digest('hex')
const vec = (a: unknown): a is Triple => Array.isArray(a) && a.length === 3 && a.every(Number.isFinite)
const ids = (h: ReturnType<typeof readHeader>) =>
  new Set(
    (h.desc.nodes || [])
      .map((n) => n.extras?.partscopeId || n.name)
      .filter((id): id is string => typeof id === 'string'),
  )
export function bindBrackets(
  dir: string,
  info: RigFields | undefined,
  data: Pick<ModelData, 'brackets'> & { components: { id: string }[] },
  source: Buffer,
  put: (name: string, data: Buffer) => string,
) {
  const variants: Record<string, MeasuredCardBracket> = {}
  for (const key of ['low', 'full']) {
    const name = 'variants/bracket-' + key
    const path = resolve(dir, name + '.json')
    if (!existsSync(path)) continue
    const spec = readJSON<BracketSpec>(path)
    const { id, label, detail, profile, grade, evidenceKind, geometry, min, max, hide, replaces } = spec
    need(
      info &&
        data &&
        key !== info.profile &&
        key === profile &&
        id === 'bracket-' + key &&
        spec.file === id + '.glb',
      '挡片规格错误',
    )
    need(spec.units === 'mm' && spec.baseSHA256 === hash(source), '备选挡片与主卡版本不符')
    need(
      vec(min) &&
        vec(max) &&
        max.every((v, i) => v > at(min, i)) &&
        vec(geometry?.holdDown) &&
        vec(geometry?.axis) &&
        Math.abs(Math.hypot(...geometry.axis) - 1) < 1e-5 &&
        geometry.sheet > 0 &&
        geometry.holdSlotWidth > 0,
      '挡片边界或锁点数据无效',
    )
    const base = ids(readHeader(source))
    need(
      !base.has(id) &&
        Array.isArray(hide) &&
        hide.includes(replaces) &&
        hide.every((i) => base.has(i)) &&
        data.components.some((c) => c.id === replaces),
      '备选挡片的替换关系不成立',
    )
    const bytes = readFileSync(resolve(dir, name + '.glb'))
    need(spec.sha256 === hash(bytes) && ids(readHeader(bytes)).has(id), '备选挡片文件或分件 ID 不匹配')
    variants[key] = {
      id,
      label,
      detail,
      profile,
      grade,
      evidenceKind,
      geometry,
      min,
      max,
      hide,
      replaces,
      url: put(name + '.glb', bytes),
    }
  }
  if (info && Object.keys(variants).length) info.brackets = data.brackets = variants
}
