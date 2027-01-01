import type { Barrier } from '@partscope/fit/types'
import { Group, Mesh, MeshStandardMaterial } from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'

// Frame of the removable end connector, in mm. The fixed keying plate
// stays put when the owner reverses the cable cap. Contacts and latches
// are a package option. No voltage or pin order is inferred from the mesh.
export function fanTap(module: Barrier, exitIndex: number, material: MeshStandardMaterial) {
  if (!module?.size || !module.center || !module.rotation) throw new Error('Missing fan tap pose')
  const {
    size: [depth, w, h],
    center,
    rotation,
    latches,
    contacts,
  } = module
  const node = new Group()
  node.position.fromArray(center)
  node.quaternion.fromArray(rotation)
  node.name = 'fan-rail-adapter'
  const body: RoundedBoxGeometry[] = [],
    contact: RoundedBoxGeometry[] = []
  function panel(
    parts: RoundedBoxGeometry[],
    x: number,
    y: number,
    z: number,
    dx: number | undefined,
    dy: number | undefined,
    dz: number | undefined,
    r: number,
  ) {
    if (
      dx == null ||
      dy == null ||
      dz == null ||
      ![x, y, z, dx, dy, dz].every(Number.isFinite) ||
      Math.min(dx, dy, dz) <= 0
    )
      return
    const g = new RoundedBoxGeometry(dx, dy, dz, 2, Math.min(r, dx * 0.44, dy * 0.44, dz * 0.44))
    parts.push(g.translate(x - depth / 2, y, z))
  }
  function emit(parts: RoundedBoxGeometry[], material: MeshStandardMaterial, name: string) {
    const mesh = new Mesh(mergeGeometries(parts), material)
    mesh.name = name
    mesh.castShadow = mesh.receiveShadow = true
    node.add(mesh)
    for (const g of parts) g.dispose()
  }
  const keyed = Array.isArray(latches) && latches.length && contacts
  const x = keyed ? 0.2 : 0
  const shoulder = depth * 0.42
  panel(body, (shoulder + x) / 2, 0, 0, shoulder - x, w, h, 0.32)
  panel(body, shoulder + 0.07, 0, 0, 0.14, w - 0.57, h - 0.57, 0.04)
  panel(body, (depth + shoulder + 0.14) / 2, 0, 0, depth - shoulder - 0.14, w - 0.12, h - 0.12, 0.44)
  if (keyed && latches && contacts) {
    for (const { y, neck, head } of latches.slice(0, 4)) {
      panel(body, -0.65, y, 0, 1.7, 3.2, neck, 0.14)
      panel(body, -2.075, y, 0, 1.15, 3.2, head, 0.12)
    }
    for (const sign of [-1, 1]) {
      panel(body, 0.1, 0, sign * (h / 2 - 1.47), 0.2, w - 1.2, 1.65, 0.08)
    }
    const { count, pitch, width, y } = contacts
    for (let i = 0; i < Math.min(16, count); i++)
      panel(contact, 0.14075, y, (i - (count - 1) / 2) * pitch, 0.1185, width, pitch * 0.82, 0.045)
    if (contact.length)
      emit(
        contact,
        new MeshStandardMaterial({ color: 0xd8ae55, metalness: 0.86, roughness: 0.33 }),
        'contact-strips',
      )
    const side = exitIndex === 1 ? 1 : -1
    // The two stepped ribs are strain relief, within the straight lead.
    // The neck starts flush with the cap and joins each rib. With a keyed
    // cap the cable centre lies 1.30 mm inboard of the outside face.
    let start = -0.06
    for (const [len, thickness, height] of [
      [0.24, 3, 4.3],
      [0.75, 3.4, 4.85],
      [0.3, 3, 4.3],
      [0.75, 3.4, 4.85],
      [0.58, 3.04, 4.3],
    ] as const) {
      panel(body, depth - 1.3, side * (w / 2 + start + len / 2), 0, thickness, len, height, 0.17)
      start += len
    }
  }
  emit(body, material, 'adapter-shell')
  return node
}
