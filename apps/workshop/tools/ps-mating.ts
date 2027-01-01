import { indexable } from '../../web/src/platform/products.ts'
import { at } from '../engine/coordinates.ts'
import type { InspectionCandidate } from './ps/inspection-input.ts'
import type { StationProduct, StationRig, BuildInput } from './ps/station.ts'
// Rebuild all allowed tower/top-flow poses with the same measurement code as
// ps-publish. A local candidate can be inspected before it has a public version.
import { dirname, resolve } from 'node:path'
import { ModelStore, readInstalled } from '@partscope/store'
import { sanitize } from '@partscope/fit/selection'
import { args, run, readJSON, output, writeJSON } from './ps/common.ts'
import { localAsset } from './ps/product-view.ts'
import { coolerSurvey } from './ps/cooler-survey.ts'

run(async () => {
  const [files, opt] = args('config out id', '')
  if (opt.help || (!opt.id && !files.length)) {
    console.log(
      'node tools/ps-mating.ts (--id cooler-id | work/product.json) [--config build.json] [--out results.json]',
    )
    return
  }
  if (files.length + (opt.id ? 1 : 0) !== 1)
    throw Error('一次只复核一个散热器，可传工位 product.json 或 --id')
  const out = opt.out
  if (
    out &&
    (files.concat(opt.config || []).some((file) => resolve(file) === resolve(out)) || !out.endsWith('.json'))
  )
    throw Error('报告应写入单独的 JSON 文件')
  const s = new ModelStore()
  try {
    let entry: InspectionCandidate, rig: Partial<StationRig> | undefined, bytes: Buffer
    if (files.length) {
      const dir = dirname(resolve(at(files, 0))),
        p = readJSON<StationProduct>(at(files, 0))
      if (p.category !== 'cooler') throw Error('请选择 CPU 散热器工位')
      rig = readJSON<StationRig>(resolve(dir, 'rig.json'))
      entry = { type: 8, id: p.id, name: p.name, brand: p.brand }
      bytes = localAsset(dir, p.model)
    } else {
      const active = indexable(s.catalog().products).find((p) => p.id === opt.id && p.type === 8)
      if (!active?.modelUrl) throw Error('未找到已启用的 CPU 散热器模型')
      const { coolerSurvey: _previous, ...candidate } = active
      entry = candidate
      rig = active.rig
      bytes = readInstalled(active.modelUrl, s.root)
    }
    if (!rig?.info?.mountTurns?.length) throw Error('模型未声明可用的安装方向')
    const source: BuildInput | undefined = opt.config ? readJSON<BuildInput>(opt.config) : rig.example
    if (!source) throw Error('请传入装机台导出的清单 --config')
    const example = sanitize(source.configuration || source)
    if (example.cooler !== entry.id) throw Error('装机清单与待复核的散热器编号不同')
    const study = await coolerSurvey(s, entry, { ...rig, example }, bytes)
    if (!study) throw Error('无法登记可用安装位，请确认已启用指定主板、CPU 和机箱，并提供相应的装机参数')
    const report = {
      cooler: entry.id,
      version: entry._bundle?.version || 'trial',
      cpu: example.cpu,
      units: 'mm',
      scope:
        '复测已登记方向及后框装法，装入主板扩展卡。交线范围不代表穿透深度。未计算线束、弹性压缩和装配公差。',
      ...study,
    }
    if (opt.out) {
      writeJSON(opt.out, report)
      output({
        file: opt.out,
        board: study.board,
        chassis: study.chassis,
        caseProfile: study.caseProfile,
        poses: Object.entries(study.runs).map(([turn, r]) => ({
          degrees: Number(turn) * 90,
          cardGap: r.extensionGap,
          cardHits: r.extension.length,
          boardHits: r.board.length,
          memory: r.dimms
            ? Object.fromEntries(Object.entries(r.dimms.slots).map(([id, s]) => [id, s.gap]))
            : null,
          caseHits: {
            default: r.chassis.length,
            ...Object.fromEntries(Object.entries(r.rear ?? {}).map(([id, hits]) => [id, hits.length])),
          },
        })),
      })
    } else output(report)
  } finally {
    s.close()
  }
})
