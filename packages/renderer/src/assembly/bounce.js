import { PointLight, Vector3 } from 'three'

// A fixed number of incident lights lets already-hot material programs
// survive a fan, GPU or DIMM swap. The full guide shader still samples
// every registered cell. These are nearby spill approximations only.
export function bounceRig(scene, budget) {
  const lamps = Array.from({ length: budget }, () => {
    const lamp = new PointLight(0xffffff, 0, 0.086, 2)
    scene.add(lamp)
    return lamp
  })
  let assignments = []
  return {
    install(instances) {
      assignments = []
      const each = instances
        .map((root) => {
          const points = []
          root.traverseVisible((node) => {
            if (node.userData.psSpill) points.push(node)
          })
          return points
        })
        .filter((list) => list.length > 0)
      // Round-robin between installed devices; sample a long strip evenly.
      for (const group of each) group.capacity = 0
      let slots = budget
      while (slots && each.some((g) => g.capacity < g.length)) {
        for (const group of each)
          if (slots > 0 && group.capacity < group.length) {
            group.capacity++
            slots--
          }
      }
      for (const g of each) {
        for (let i = 0; i < g.capacity; i++)
          assignments.push(g[Math.floor(((i + 0.5) * g.length) / g.capacity)])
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
export function recipeSources(group) {
  const lamps = []
  group.traverse((node) => {
    if (node.isPointLight) lamps.push(node)
  })
  for (const lamp of lamps) {
    lamp.userData.psSpill = true
    // A layer outside the drawing camera still gets world transforms.
    lamp.layers.set(31)
    lamp.distance *= 0.001
  }
}

export function guideSources(group, bindings) {
  const sources = []
  const unique = new Map()
  for (const { mesh, key, u } of bindings) {
    const g = mesh.geometry
    if (!g.boundingBox) g.computeBoundingBox()
    if (g.boundingBox.isEmpty()) continue
    const size = g.boundingBox.getSize(new Vector3())
    const length = size.length()
    if (length < 0.001) continue
    const winner = unique.get(key)
    if (!winner || length > winner.length) unique.set(key, { mesh, length, key, u })
  }
  group.updateMatrixWorld(true)
  for (const { mesh, key, u } of unique.values()) {
    const point = mesh.geometry.boundingBox.getCenter(new Vector3())
    const lamp = new PointLight(0, 0, 0.075, 2)
    lamp.position.copy(point)
    lamp.layers.set(31)
    lamp.userData.psSpill = true
    mesh.add(lamp)
    sources.push({ lamp, key, u })
  }
  return (on, rig) => {
    for (const { lamp, key, u } of sources) {
      rig.sample(lamp.color, key, u)
      lamp.intensity = on ? 0.00013 : 0
    }
  }
}
