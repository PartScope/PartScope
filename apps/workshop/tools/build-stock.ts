import type { StockRecord } from '../engine/stock/registry.ts'
import { readJSON } from './ps/common.ts'
import type { SolidBody } from '../engine/production/types.ts'
type StockInfo = Omit<
  StockRecord,
  'key' | 'model' | 'bytes' | 'size' | 'datum' | 'triangles' | 'materials' | 'images'
>
export type PinnedStep = Pick<
  StockInfo,
  | 'id'
  | 'version'
  | 'group'
  | 'title'
  | 'footprint'
  | 'mount'
  | 'pins'
  | 'pitch'
  | 'aliases'
  | 'url'
  | 'credit'
> & { sha256: string; path: string }
// Build the offline, redistributable stock catalogue. Original KiCad STEP files and
// copyright notices remain adjacent to the converted meshes. No workshop DB is touched.
import fs from 'node:fs'
import { resolve } from 'node:path'
import load from 'occt-import-js'
import { root, sha, hash, need } from '../engine/util.ts'
import { author, starterKits } from '../engine/stock/house.ts'
import { tessellate } from '../engine/stock/step.ts'
import { meshInfo } from '../engine/stock/shape.ts'
import { inspectModel } from '../engine/glb.ts'
const base = resolve(root, 'parts'),
  catalog = readJSON<{ rev: string; files: PinnedStep[] }>(resolve(base, 'kicad.lock.json'))
const records: StockRecord[] = []
fs.mkdirSync(resolve(base, 'models'), { recursive: true })
const oc = await load()
async function emit(shape: Pick<SolidBody, 'bytes' | 'datum'>, def: StockInfo) {
  const { bytes, datum } = shape
  const info = await meshInfo(bytes),
    meta = await inspectModel(bytes)
  need(!meta.noPBR && !meta.normalMissing && info.triangles === meta.triangles, 'Invalid model ' + def.id)
  const key = def.id + '@' + def.version
  const file = 'models/' + key + '.glb'
  const record = { ...def, key, datum, ...info, model: sha(bytes), bytes: bytes.length }
  fs.writeFileSync(resolve(base, file), bytes)
  records.push(record)
}
for (const f of catalog.files) {
  const { url, sha256, path: _path, credit, ...def } = f
  const file = 'kicad/' + f.footprint + '.step',
    b = fs.readFileSync(resolve(base, file))
  need(sha(b) === sha256, 'Damaged STEP file ' + file)
  need(b.toString('utf8', 0, 2048).includes('CC-BY-SA 4.0') && credit, 'Check author/license ' + file)
  const shape = await tessellate(oc, b, f.group)
  const hint =
    f.group === 'pinHeader'
      ? '第 1 脚为原点，局部负 Y 方向递增，＋Z 为插接方向。'
      : '原 STEP 的局部原点随模型记录，核对焊脚方向后再装配。'
  await emit(shape, {
    ...def,
    source: 'kicad',
    license: 'CC-BY-SA-4.0+KiCad',
    credit,
    url,
    revision: catalog.rev,
    original: sha256,
    file,
    origin: 'step',
    note: hint,
    mpn: [],
  })
}
for (const s of starterKits) {
  const a = await author(s.params)
  await emit(a, {
    ...a.definition,
    id: s.id,
    version: s.version,
    aliases: [a.definition.footprint],
    source: 'studio',
    origin: 'parameter',
    license: 'author',
    credit: 'PartScope · 参数化器件',
    url: '',
    revision: 'ps-param/1',
    note: '由公共模板生成。尺寸须按目标板照片或图纸复核。',
    mpn: [],
  })
}
const manifest = {
  format: 'PartScope/stock/1',
  license: sha(fs.readFileSync(resolve(base, 'kicad/LICENSE.md'))),
  records,
}
fs.writeFileSync(
  resolve(base, 'registry.json'),
  JSON.stringify({ ...manifest, digest: hash(manifest) }, null, 2) + '\n',
)
const credits = records
  .filter((v) => v.source === 'kicad')
  .map((r) => ['- ' + r.footprint, r.credit, r.url].join(' | '))
fs.writeFileSync(
  resolve(base, 'CREDITS.md'),
  [
    '# Third-party component models',
    '',
    'The original STEP files in kicad/ are a subset of KiCad Packages3D, revision ' + catalog.rev + '.',
    'They and their tessellated GLB counterparts (models/kicad.*) are provided under CC BY-SA 4.0 with the KiCad library exception.',
    'Retain the upstream attribution and kicad/LICENSE.md with this collection. Full terms at https://creativecommons.org/licenses/by-sa/4.0/legalcode .',
    'Changes by PartScope: tessellation with Open CASCADE, conversion from mm to metres, centering around the bounding box and PBR material assignments. The original STEP files are unmodified.',
    'The files named ps.* are independently constructed by the PartScope parametric templates. They do not incorporate the STEP meshes.',
    '',
    ...credits,
    '',
  ].join('\n'),
)
console.log(
  records.length,
  'validated assets',
  records.reduce((n, r) => n + r.bytes, 0),
  'bytes',
)
