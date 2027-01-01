// Shared with the station's offline WebGL renderer. Coordinates follow the
// release model, not the user's last view. ZYX camera, Euler angles in degrees.
export const recipe = 'studio-2'
export const archiveKey = (hash: string, turn = 0) => ['catalog', recipe, hash, turn].join('/')
const types = ['board', 'cpu', 'gpu', 'ram', 'ssd', 'fan', 'psu', 'chassis', 'cooler', 'bay', 'aic']
const angles = [
  [22, 19],
  [22, 19],
  [17, 20],
  [19, 18],
  [20, 16],
  [22, 19],
  [32, 32],
  [21, 33],
  [20, 16],
  [22, 29],
  [19, 21],
] as const
export function catalogPose(type: string | number, width: number, height: number, turn = 0, back = false) {
  const i = typeof type === 'string' ? types.indexOf(type) : type
  const rotate = i === 4 && height > width * 1.13 ? 90 : i === 0 && width > height * 1.14 ? 90 : 0
  const [pitch, yaw] = angles[i] || angles[4]
  return { pitch, yaw, roll: -9, rotate: rotate + turn, back }
}
