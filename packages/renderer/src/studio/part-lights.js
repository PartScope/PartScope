import { PointLight } from 'three'

// Three includes the number of visible lights in every lit material's
// program key. Removing the shell also removes its LEDs from traversal.
// Keep exactly one slot for each unshadowed source throughout the view.
// A hidden bulb contributes zero radiance and retains its transform and
// colour controller on the original part, including while exploded.
export function reservePartLights(scene, group) {
  const entries = []
  group.traverse((source) => {
    if (!source.isPointLight || source.castShadow) return
    const dark = new PointLight(0, 0, 0.0001)
    dark.name = 'Unlit channel'
    dark.position.set(0, 0, -2)
    dark.visible = false
    scene.add(dark)
    entries.push({ source, dark })
  })
  if (!entries.length) return
  function update() {
    for (const { source, dark } of entries) {
      let ancestor = source
      while (ancestor && ancestor !== scene && ancestor.visible) ancestor = ancestor.parent
      dark.layers.mask = source.layers.mask
      dark.visible = ancestor !== scene
    }
  }
  update()
  return update
}
