import type { StudioRig } from '../studio/types.ts'
import { isPointLight } from '../objects.ts'
import type { Group, Scene, Object3D, Mesh } from 'three'
import { PointLight, Vector3 } from 'three'

// A fixed number of incident lights lets already-hot material programs
// survive a fan, GPU or DIMM swap. The full guide shader still samples
// every registered cell. These are nearby spill approximations only.
export function bounceRig(scene: Scene, budget: number) {
  const lamps = Array.from({ length: budget }, () => {
    const lamp = new PointLight(0xffffff, 0, 0.086, 2)
    scene.add(lamp)
    return lamp
  })
  let assignments: PointLight[] = []
  return {
    install(instances: Object3D[]) {
      assignments = []
      const each = instances
        .map((root) => {
          const points: PointLight[] = []
          root.traverseVisible((node) => {
            if (isPointLight(node) && node.userData.psSpill) points.push(node)
          })
          return { points, capacity: 0 }
        })
        .filter((list) => list.points.length > 0)
      // Round-robin between installed devices; sample a long strip evenly.

      let slots = budget
      while (slots && each.some((g) => g.capacity < g.points.length)) {
        for (const group of each)
          if (slots > 0 && group.capacity < group.points.length) {
            group.capacity++
            slots--
          }
      }
      for (const g of each) {
        for (let i = 0; i < g.capacity; i++)
          assignments.push(g.points[Math.floor(((i + 0.5) * g.points.length) / g.capacity)]!)
      }
    },
    update() {
      for (const [i, lamp] of lamps.entries()) {
        const source = assignments[i]
        if (!source) {
          lamp.intensity = 0
          continue
        }
        source.updateWorldMatrix(true, false)
        lamp.position.setFromMatrixPosition(source.matrixWorld)
        lamp.color.copy(source.color)
        lamp.intensity = source.intensity
        lamp.distance = source.distance || 0.105
      }
    },
  }
}

// Keep transform-only sources in the part hierarchy so explosion, duplicated
// DIMMs and hiding the fan bracket move the spill with the actual optics.
export function recipeSources(group: Group) {
  const lamps: PointLight[] = []
  group.traverse((node) => {
    if (isPointLight(node)) lamps.push(node)
  })
  for (const lamp of lamps) {
    lamp.userData.psSpill = true
    // A layer outside the drawing camera still gets world transforms.
    lamp.layers.set(31)
    lamp.distance *= 0.001
  }
}

type Emitter = { mesh: Mesh; key: string; u: number }
export function guideSources(group: Group, bindings: Emitter[]) {
  const sources: { lamp: PointLight; key: string; u: number }[] = []
  const unique = new Map<string, Emitter & { length: number }>()
  for (const { mesh, key, u } of bindings) {
    const g = mesh.geometry
    if (!g.boundingBox) g.computeBoundingBox()
    if (!g.boundingBox || g.boundingBox.isEmpty()) continue
    const size = g.boundingBox.getSize(new Vector3())
    const length = size.length()
    if (length < 0.001) continue
    const winner = unique.get(key)
    if (!winner || length > winner.length) unique.set(key, { mesh, length, key, u })
  }
  group.updateMatrixWorld(true)
  for (const { mesh, key, u } of unique.values()) {
    const point = mesh.geometry.boundingBox!.getCenter(new Vector3())
    const lamp = new PointLight(0, 0, 0.075, 2)
    lamp.position.copy(point)
    lamp.layers.set(31)
    lamp.userData.psSpill = true
    mesh.add(lamp)
    sources.push({ lamp, key, u })
  }
  return (on: boolean, rig: StudioRig) => {
    for (const { lamp, key, u } of sources) {
      rig.sample(lamp.color, key, u)
      lamp.intensity = on ? 0.00013 : 0
    }
  }
}
