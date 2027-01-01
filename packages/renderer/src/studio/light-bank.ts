import type { DirectionalLight, RectAreaLight, Vector3 } from 'three'

type Lamp = DirectionalLight | RectAreaLight
type Position = readonly [number, number, number]
type Softbox = readonly [Position, number, number, number, number, number]

// The film set uses a long key, a cool silver edge and an opposing warm edge.
// Each bank is aimed at the centre of the product. Roll is in the panel's
// local plane. Distances and both sides scale together to preserve solid angle.
const boxes: readonly Softbox[] = [
  [[0.372, -0.012, 0.16], 0.036, 0.68, 13.6, 0xc9e1ff, 0.21],
  [[0.115, 0.224, -0.44], 0.86, 0.039, 21, 0xc4ddff, -0.44],
  [[-0.26, 0.295, 0.46], 0.657, 0.148, 7.2, 0xe3edff, -0.43],
  [[-0.45, -0.135, -0.235], 0.046, 0.765, 12, 0xffaf76, -0.15],
  [[0.125, 0.028, 0.535], 0.275, 0.61, 1.42, 0xddeaff, -0.24],
  [[-0.41, 0.13, 0.26], 0.4, 0.042, 6.5, 0xffe8cc, 0.1],
]

export function studioBank(lamps: [Lamp, Vector3][], size: number) {
  const neutrals = lamps.map(([light, position]) => ({
    position: position.clone(),
    color: light.color.clone(),
    power: light.intensity,
    width: 'width' in light ? light.width : 0,
    height: 'height' in light ? light.height : 0,
  }))
  const scale = Math.min(2.25, Math.max(0.14, size / 0.32))
  function place(film: boolean) {
    for (const [i, neutral] of neutrals.entries()) {
      const [light, position] = lamps[i]!
      if (!film) {
        position.copy(neutral.position)
        light.color.copy(neutral.color)
        light.intensity = neutral.power
        if ('width' in light) {
          light.width = neutral.width
          light.height = neutral.height
        }
      } else if ('width' in light) {
        const panel = boxes[i - 1]
        if (!panel) continue
        const [at, w, h, power, color] = panel
        position.set(...at).multiplyScalar(scale)
        light.width = w * scale
        light.height = h * scale
        light.intensity = power
        light.color.set(color)
      } else {
        position.set(-0.74, 0.74, 0.695)
        light.color.set(0xfff4e9)
        light.intensity = 1.55
      }
    }
  }
  return { place, roll: (i: number) => (i < neutrals.length ? (boxes[i - 1]?.[5] ?? 0) : 0) }
}
