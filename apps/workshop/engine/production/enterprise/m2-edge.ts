import { bodyMesh } from '../mesh.ts'
import { need } from '../../util.ts'
import { readGLB } from '../../stock/shape.ts'
import { moduleCard } from '../solids.ts'

// A library record contains only the paired contacts. Test them on a complete
// card so a floating pad, swapped key, or offset bank cannot pass inspection.
async function inspect(
  spec: { id: string; pins: number; pitch: number; fit: { datum: number } },
  key: string,
  bytes: Buffer,
) {
  const [{ worldGeometry, transformOf }, { verifyInterfaces }] = await Promise.all([
    import('../assembly.ts'),
    import('../gauges.ts'),
  ])
  const width = 30,
    height = 22
  const place = async (id: string, buffer: Buffer, x: number) => {
    const { scene } = await readGLB(buffer),
      nodes = scene.listChildren()
    need(nodes.length === 1 && nodes[0]?.getMesh() && !nodes[0].listChildren().length, 'M.2 库件须为单体网格')
    need(
      nodes[0] && nodes[0].getMatrix().every((n, i) => Math.abs(n - (i % 5 === 0 ? 1 : 0)) < 1e-7),
      'M.2 库件须使用原始装配基准',
    )
    const matrix = transformOf({ width, height }, { x, y: 11, z: 0, side: 'front', angle: 0 })
    return {
      id,
      primitives: bodyMesh(scene)
        .listPrimitives()
        .map((p) => worldGeometry(p, matrix)),
    }
  }
  const { board } = await moduleCard(width, key, 'black', { separate: true })
  const places = [
    await place('board', board.bytes, width / 2),
    await place('fingers', bytes, width - spec.fit.datum),
  ]
  const g = {
    id: spec.id,
    owner: 'fingers',
    type: 'm2-' + key.toLowerCase(),
    contacts: spec.pins,
    pitch: spec.pitch,
  }
  const [result] = verifyInterfaces(
    { size: [width, height, 0.8], places },
    { base: 'board', size: [width, height], gauges: [g] },
    0,
  )
  need(
    result &&
      'land' in result &&
      result.pins.every(
        (p) => Math.abs(p.leading - 0.27) < 0.001 && Math.abs(p.depth - (p.face > 0 ? 2 : 2.5)) < 0.001,
      ),
    '公共触片与 v2 标称趾端或根部基准不一致',
    422,
    'GAUGE',
  )
  return result
}

export const m2Standards = (
  [
    ['M', 67],
    ['BM', 59],
  ] as const
).map(([key, pins]) => {
  const title = key === 'M' ? 'M' : 'B+M'
  const url = 'https://myriad.splitkb.com/assets/pdf/m2_spec.pdf'
  const spec = {
    id: 'm2-' + key.toLowerCase() + '-' + pins + '-v2',
    version: '2.0.0',
    group: 'connector',
    mount: 'other',
    title: 'M.2 · ' + title + ' 键 · ' + pins + ' 位双面金手指',
    footprint: 'M.2-Edge-' + key + '-' + pins + 'P-0.50-Paired-v2',
    pins,
    pitch: 0.5,
    size: [2.23, 18.85, 0.8],
    sources: [
      { title: 'PCI Express M.2 1.0 · §2.3.5 figures 15–17 · card edge and pad depths', url, page: 39 },
      { title: 'PCI Express M.2 1.0 · mechanical keying and contact numbering', url, page: 42 },
    ],
    note: '仅含双面触片。卡边、倒角、阻焊开窗和固定半孔随设备基板，量规在 2230 基准板上检查。无内部走线。',
    fit: {
      key,
      datum: 1.385,
      leading: 0.27,
      opening: [2, 2.5],
      slots: key === 'M' ? [17.125] : [5.375, 17.125],
      gap: 1.2,
      slotDepth: 3.5,
      shoulder: 4,
      cardWidth: 19.85,
      bevel: 0.24,
      angle: 20,
      substrate: 0.76,
    },
  }
  return {
    ...spec,
    make: async () => (await moduleCard(30, key, 'black', { separate: true })).contacts,
    validate: (bytes: Buffer) => inspect(spec, key, bytes),
  }
})
