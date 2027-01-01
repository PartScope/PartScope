import type { Pose } from '@partscope/fit/types'
import * as T from 'three'

// Constant-width stamped pressing, section in the package XZ plane.
// Roll up off the raised IHS, seat on its lower shoulder, then return
// to the two existing flat mounting lands on the load plate.
export function pressureTabs({ z, slope, land, owner }: NonNullable<Pose['pressureTabs']>) {
  const at = (x: number) => z + slope * (x - 17.75)
  const shape = new T.Shape()
  shape.moveTo(17.23, at(17.23) + 0.14)
  shape.quadraticCurveTo(17.23, at(17.23), 17.39, at(17.39))
  shape.lineTo(18.24, at(18.24))
  shape.bezierCurveTo(18.49, at(18.49), 18.56, z + 0.1, 18.77, z + 0.1)
  shape.bezierCurveTo(19.43, z + 0.1, 19.36, land, 20.06, land)
  shape.lineTo(20.97, land)
  shape.lineTo(20.97, land + 0.45)
  shape.lineTo(20.76, land + 0.54)
  shape.bezierCurveTo(20.04, land + 0.57, 20.15, z + 0.82, 19.12, z + 0.82)
  shape.lineTo(17.66, z + 0.82)
  shape.quadraticCurveTo(17.23, z + 0.82, 17.23, z + 0.47)
  shape.closePath()
  const geometry = new T.ExtrudeGeometry(shape, {
    depth: 6.54,
    bevelSegments: 4,
    curveSegments: 12,
    bevelThickness: 0.1,
    bevelOffset: -0.043,
    bevelSize: 0.043,
  })
  geometry.translate(0, 0, -3.27).rotateX(Math.PI / 2)
  const steel = new T.MeshStandardMaterial({ color: 0xb3b4b2, metalness: 0.81, roughness: 0.34 })
  const group = new T.Group()
  group.name = 'AM5 · ' + owner
  for (const sign of [-1, 1]) {
    const tab = new T.Mesh(geometry, steel)
    tab.rotation.z = sign < 0 ? Math.PI : 0
    tab.userData.partscopeId = owner
    tab.castShadow = true
    tab.receiveShadow = true
    group.add(tab)
  }
  return group
}
