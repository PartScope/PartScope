import * as T from 'three'
import { fastenerSets } from '@partscope/fit/fasteners'

// The short case screws and optional shim are assembly hardware. The
// factory fan screws stay on the radiator in both the kit and the studio.
export function radiatorFasteners(fixture?: Parameters<typeof fastenerSets>[0]) {
  const sets = fastenerSets(fixture)
  if (!sets.length) return
  if (sets.length === 1) return boltSet(sets[0]!)
  const assembly = new T.Group()
  for (const set of sets) assembly.add(boltSet(set))
  return assembly
}

function boltSet(fixture: ReturnType<typeof fastenerSets>[number]) {
  const { sheet, depth, washer, fastener: bolt, screws, into } = fixture
  const root = new T.Group()
  const dir = new T.Vector3(...into)
  const underside = -(sheet + (washer?.height || 0))
  const outer = underside - bolt.height
  const R = bolt.head / 2
  const edge = Math.min(0.14, R * 0.06, bolt.height * 0.12)
  const material = new T.MeshStandardMaterial({ color: 0x494743, metalness: 0.78, roughness: 0.32 })
  const recess = new T.MeshStandardMaterial({ color: 0x131315, metalness: 0.52, roughness: 0.45 })
  const color = new T.MeshStandardMaterial({ color: 0xa09b95, metalness: 0.72, roughness: 0.32 })
  const orient = new T.Quaternion().setFromUnitVectors(new T.Vector3(0, 0, 1), dir)
  const instances = (geo: T.BufferGeometry, mat: T.MeshStandardMaterial) => {
    const mesh = new T.InstancedMesh(geo, mat, screws.length)
    for (const [i, s] of screws.entries()) {
      mesh.setMatrixAt(
        i,
        new T.Matrix4().makeRotationFromQuaternion(orient).setPosition(new T.Vector3(...s.at)),
      )
    }
    mesh.castShadow = true
    mesh.receiveShadow = true
    root.add(mesh)
  }
  const circle = (r: number) => new T.Shape().absarc(0, 0, r, 0, Math.PI * 2, false)
  const extrude = (profile: T.Shape, at: number, length: number, e = edge) =>
    new T.ExtrudeGeometry(profile, {
      depth: length - 2 * e,
      curveSegments: 32,
      bevelEnabled: true,
      bevelThickness: e,
      bevelSize: e,
      bevelSegments: 4,
    }).translate(0, 0, at + e)
  const shape = circle(R - edge)
  const cross = new T.Path(),
    x = R * 0.5,
    y = R * 0.115
  cross.moveTo(-x, y)
  for (const [a, b] of [
    [-y, y],
    [-y, x],
    [y, x],
    [y, y],
    [x, y],
    [x, -y],
    [y, -y],
    [y, -x],
    [-y, -x],
    [-y, -y],
    [-x, -y],
  ] as const)
    cross.lineTo(a, b)
  cross.closePath()
  shape.holes.push(cross)
  instances(extrude(shape, outer, bolt.height), material)
  instances(
    new T.CylinderGeometry(R * 0.61, R * 0.61, 0.1, 32)
      .rotateX(Math.PI / 2)
      .translate(0, 0, outer + bolt.height * 0.46),
    recess,
  )
  instances(
    new T.CylinderGeometry(bolt.shaft / 2, bolt.shaft / 2, depth - underside, 32)
      .rotateX(Math.PI / 2)
      .translate(0, 0, (depth + underside) / 2),
    material,
  )
  if (washer) {
    const e = Math.min(0.045, washer.height * 0.18)
    const ring = circle(washer.outside / 2 - e)
    ring.holes.push(new T.Path().absarc(0, 0, washer.inside / 2 + e, 0, Math.PI * 2, true))
    instances(extrude(ring, underside, washer.height, e), color)
  } else color.dispose()
  root.name = '冷排安装短钉 · 试配'
  return root
}
