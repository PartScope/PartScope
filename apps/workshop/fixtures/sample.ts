import type { SourceMeta, XY } from '../engine/project-types.ts'
import type { Library } from '../engine/library.ts'
import sharp from 'sharp'
import {
  W,
  H,
  D,
  REV,
  spec,
  control,
  holes,
  list,
  routes,
  pcbText,
  pins,
  palette,
  padsFor,
} from './target.ts'
import { fixtureGLB } from './geometry.ts'
import { design, attach, decideBoard, registration } from '../engine/project.ts'
import { inspectModel } from '../engine/glb.ts'
import { validateBom } from '../engine/assembly.ts'
import { policy } from '../rules/contract.ts'
const hex = (n: number) => '#' + n.toString(16).padStart(6, '0')
const rect = (x: number, y: number, w: number, h: number, c: string, r = 0.1) =>
  '<rect x="' +
  (x - w / 2) +
  '" y="' +
  (y - h / 2) +
  '" width="' +
  w +
  '" height="' +
  h +
  '" rx="' +
  r +
  '" fill="' +
  c +
  '"/>'
export async function drawing(view: string) {
  const mirror = view === 'back',
    side = view === 'side',
    angle = view === 'angle'
  const boxView = view === 'detail' ? '32 15 24 24' : '-6 -5 100 64'
  let svg =
    '<svg xmlns="http://www.w3.org/2000/svg" width="1800" height="' +
    (view === 'detail' ? 1800 : 1152) +
    '" viewBox="' +
    boxView +
    '">' +
    rect(44, 27, 140, 100, '#edf3f6')
  if (side) {
    for (const p of list) svg += rect(p.x, 27 - p.z, p.w, p.d, hex(palette[p.material]))
  } else {
    svg +=
      '<g transform="' +
      (mirror
        ? 'translate(88 0) scale(-1 1)'
        : angle
          ? 'translate(20 8) skewX(-22) scale(.8 .76)'
          : 'translate(0 0)') +
      '">'
    svg += rect(44, 27, W, H, hex(palette.mask), 2.5)
    for (const [x, y] of holes)
      svg +=
        '<circle cx="' +
        x +
        '" cy="' +
        y +
        '" r="2.65" fill="#e0ad6c"/><circle cx="' +
        x +
        '" cy="' +
        y +
        '" r="1.55" fill="#edf3f6"/>'
    for (const q of routes)
      if ((q.layer === 'B.Cu') === mirror)
        svg +=
          '<path fill="none" stroke="#4c999b" stroke-width="' +
          q.width +
          '" d="M' +
          q.a.join(' ') +
          ' L' +
          q.b.join(' ') +
          '"/>'
    for (const f of pins) {
      if ((f.layer === 'B.Cu') !== mirror) continue
      for (const [, x, y, w, h] of f.group) svg += rect(x + f.x, y + f.y, w, h, '#d1d5cf')
    }
    const parts = list.filter(
      (p) =>
        p.side !== 'both' &&
        (p.side === 'back') === mirror &&
        (p.id !== 'HS1' || ['front', 'angle'].includes(view)),
    )
    for (const p of parts) {
      const b = p.kind === 'ic' ? 1.45 : 0
      svg += rect(p.x, p.y, p.w - b, p.h - b, hex(palette[p.material]), 0.24)
      if (p.kind === 'spreader')
        for (let i = -7; i <= 7; i++) svg += rect(p.x + 1.36 * i, p.y, 0.66, 20.45, '#ffbd7c')
      if (p.kind === 'socket')
        for (const [, x, y] of padsFor(p.id)) svg += rect(p.x + x, p.y + y, 0.8, 0.8, '#ffc872')
      if (p.kind === 'passive')
        for (const i of [1, -1]) svg += rect(p.x + 1.06 * i, p.y, 0.44, p.h, '#e6e4d8')
    }
    svg += '</g>'
  }
  svg +=
    '<g font-family="sans-serif" font-size="1.4" fill="#224758" font-weight="bold" letter-spacing=".16"><text x="0" y="-2">PS / 04    ·    ' +
    view.toUpperCase() +
    '    ·    SYNTHETIC REFERENCE</text><text x="0" y="57">88  ×  54  ×  10.4   mm   /   CALIBRATION ONLY</text></g></svg>'
  return sharp(Buffer.from(svg)).png().toBuffer()
}
export async function specimen(lib: Library, id = 'ps-04') {
  if (lib.head(id)) return lib.read(id)
  const identity = {
    name: 'PS–04 校验板',
    manufacturer: 'PartScope',
    sku: 'PS-04',
    variant: '数值校验用 · 虚构样本',
    boardNo: 'PS04',
    revision: REV,
    width: W,
    height: H,
    depth: D,
    dimensionNote: '校验图外形和坐标表，单位 mm',
  }
  const doc = design({ category: 'fixture', identity, id })
  async function add(bytes: Buffer, meta: SourceMeta) {
    const r = await attach(lib, doc, bytes, {
      owner: 'fixture',
      origin: 'PartScope 试验台 · 合成样本',
      terms: '仅供工具链演练',
      ...meta,
    })
    return r.s
  }
  const basis = await add(Buffer.from(spec), {
    filename: 'PS04.txt',
    role: 'spec',
    label: 'PS–04 设计坐标表',
  })
  doc.identity.basis = basis.id
  const board = await add(Buffer.from(pcbText()), {
    filename: 'PS04.kicad_pcb',
    boardNo: 'PS04',
    revision: REV,
    label: 'PS–04 校验点位',
  })
  decideBoard(doc, {
    mode: 'bound',
    source: board.id,
    proof: basis.id,
    note: '内置的工程夹具和标定尺寸表采用相同原点与孔位',
  })
  const points = (fn: (mm: XY) => XY) => control.map((mm, i) => ({ px: fn(mm), mm, check: i >= 4 }))
  doc.align[board.id] = registration(doc, board, { side: 'front', points: points((p) => p) })
  for (const view of ['front', 'back', 'side', 'bare', 'detail', 'angle'] as const) {
    const s = await add(await drawing(view), {
      filename: 'PS04-' + view + '.png',
      view,
      role: 'drawing',
      label: policy.views[view] + ' · 校验图',
    })
    if (['front', 'back', 'bare'].includes(view))
      doc.align[s.id] = registration(doc, s, {
        side: view === 'back' ? 'back' : 'front',
        points: points(([x, y]) => [(6 + (view === 'back' ? W - x : x)) * 18, (5 + y) * 18]),
      })
  }
  for (const f of doc.facts) {
    f.status = 'accepted'
    f.reason = '夹具给定的期望值'
  }
  doc.bom = validateBom({
    parts: list.map((p) => ({ ...p, proof: p.ref ? board.id : basis.id })),
    zones: holes.map(([x, y]: [number, number], i) => ({
      id: 'H' + (i + 1),
      name: '固定孔 ' + (i + 1),
      kind: 'bore',
      x,
      y,
      z: 0,
      d: 12,
      r: 2.75,
      proof: basis.id,
      allowed: ['PCB'],
      reason: '基体含真实通孔，保留焊环',
    })),
  })
  const bytes = await fixtureGLB(),
    meta = await inspectModel(bytes),
    { meshNodes, ...model } = meta
  doc.model = {
    hash: lib.put(bytes),
    data: lib.putJSON(meta),
    name: 'PS04.glb',
    bytes: bytes.length,
    summary: { ...model, nodes: meshNodes.length },
  }
  return lib.commit(doc, 0, '建立校验样本，等待逐视角对照')
}
