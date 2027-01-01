import { stockBuffer, checked } from '../mesh.ts'
import type { UDIMMOptions } from './udimm-measure.ts'
import type { TypedArray } from '@gltf-transform/core'
import { hash, need, round, sha } from '../../util.ts'
import { basis, landedMesh, measureLands, measureCarrier } from './udimm-measure.ts'
import { checkedUDIMMTable } from './udimm-table.ts'
import { exposedUDIMMOutline } from './udimm-card.ts'
export { readUDIMMTable, toolingUDIMMTable, checkedUDIMMTable, udimmReferences } from './udimm-table.ts'
export { exposedUDIMMOutline, makeUDIMMInsert } from './udimm-card.ts'

// A tooling check is never a whole-module receipt. Only the exposed mode
// loads an actual PCB segment. In insert mode the key is a drawing datum.
export async function measureUDIMM(bytes: Buffer, options: UDIMMOptions = {}) {
  const b = basis(options),
    table = checkedUDIMMTable(options.mechanics)
  const mesh = await landedMesh(bytes, b)
  const { pins, cross, pitch } = measureLands(mesh, b)
  const carrier = b.detached ? null : measureCarrier(mesh, b)
  const measured = carrier?.measured
  const pcb = carrier
    ? { height: carrier.height, width: carrier.width, insertion: carrier.insertion, widths: carrier.widths }
    : null
  if (options.height != null)
    need(
      pcb && Number.isFinite(options.height) && Math.abs(options.height - pcb.height) < 0.01,
      '实测露边高度与车间登记位置不同',
    )
  const keyX = round(b.stockAt[0] + (b.reverse ? -1 : 1) * ((measured?.x ?? 68.1) - 66.675), 5)
  const key = {
    x: keyX,
    width: measured?.width ?? table.key.width,
    depth: measured?.depth ?? table.key.depth,
    measured: !!pcb,
    ...(pcb ? { widths: pcb.widths } : {}),
  }
  const centres = pins.filter((p) => p.face === 1).map((p) => p.center)
  const visible = centres.filter((v) => v < keyX).length
  need(visible === (b.reverse ? 69 : 75), '一脚面与实际装配方向不符')
  return {
    scope: b.detached ? 'contacts' : 'exposed-edge',
    version: b.version,
    orientation: b.face,
    contacts: pins.length,
    pitch,
    cross,
    banks: [visible, centres.length - visible],
    span: [Math.min(...centres), Math.max(...centres)],
    key,
    keys: pcb ? [key] : [],
    pcb,
    pins,
    rays: mesh.rays,
    thickness: table.thickness,
    asset: sha(bytes),
    mechanics: options.mechanics?.digest || null,
    deviations: [],
  }
}

// Bench-only pairing for detached public contact assets. This is a cut
// mechanical test piece without a product ID, label, full outline, artwork
// or internal parts. Never publish it as a memory module or photo reference.
export async function fixtureUDIMM(bytes: Buffer, options: UDIMMOptions = {}) {
  const { readGLB, io } = await import('../../stock/shape.ts')
  const { Shape, ExtrudeGeometry } = await import('three')
  const { height = 5.25, mechanics } = options,
    b = basis({ ...options, mode: 'exposed' })
  const { points, width, thickness, contactInset } = exposedUDIMMOutline({
    height,
    mechanics,
    face: b.face,
    version: b.version,
  })
  const { doc, scene } = await readGLB(bytes)
  need(scene.listChildren().length === 1, '量规夹具只能接收独立金手指')
  const [w, h] = b.envelope,
    [cx, y0] = b.stockAt
  const x0 = cx - w / 2,
    low = h / 2 - y0
  const edge = checked(scene.listChildren()[0]).setName(b.owner)
  edge.setTranslation([x0 * 0.001, (low + contactInset) * 0.001, b.offsetZ * 0.001])
  if (b.reverse) edge.setRotation([0, 1, 0, 0])
  const contour = new Shape()
  for (const [j, [x, y]] of points.entries()) contour[j ? 'lineTo' : 'moveTo'](x - width / 2, height - y)
  contour.closePath()
  const body = new ExtrudeGeometry(contour, { depth: thickness, bevelEnabled: false, steps: 1 }).translate(
    0,
    0,
    -thickness / 2,
  )
  const buffer = stockBuffer(doc)
  const attr = (a: TypedArray, type: 'VEC3' | 'SCALAR') =>
    doc.createAccessor().setBuffer(buffer).setType(type).setArray(a)
  const position = Float32Array.from(body.getAttribute('position').array, (n) => n * 0.001)
  const primitive = doc
    .createPrimitive()
    .setAttribute('POSITION', attr(position, 'VEC3'))
    .setAttribute('NORMAL', attr(Float32Array.from(body.getAttribute('normal').array), 'VEC3'))
    .setIndices(
      attr(
        Uint16Array.from({ length: position.length / 3 }, (_, i) => i),
        'SCALAR',
      ),
    )
    .setMaterial(
      doc
        .createMaterial('fixture')
        .setBaseColorFactor([0.03, 0.06, 0.05, 1])
        .setMetallicFactor(0.1)
        .setRoughnessFactor(0.6),
    )
  const board = doc.createNode(b.base).setMesh(doc.createMesh('UDIMM fixture').addPrimitive(primitive))
  board.setTranslation([x0 * 0.001, low * 0.001, b.offsetZ * 0.001])
  scene.addChild(board)
  body.dispose()
  return Buffer.from(await io().writeBinary(doc))
}
export async function validateUDIMMCandidate(bytes: Buffer) {
  const version = '1.1.0'
  const detached = await measureUDIMM(bytes, { version })
  const mounted = await fixtureUDIMM(bytes, { version })
  const check = await measureUDIMM(mounted, { mode: 'exposed', version })
  need(hash(detached.pins) === hash(check.pins), '装上量规后触点实测发生变化')
  return {
    ...check,
    scope: 'contact-insert-on-reference-jig',
    asset: detached.asset,
    rays: check.rays + detached.rays,
  }
}
