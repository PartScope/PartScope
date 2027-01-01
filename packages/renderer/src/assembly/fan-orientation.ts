import type { Object3D } from 'three'
import type { Motor, MatrixUndo } from './types.ts'
import type { ExitVariant } from '@partscope/fit/types'
import { BoxGeometry, Group, Matrix4, Mesh, MeshStandardMaterial, Vector3 } from 'three'

const v = (a: number[]) => new Vector3(...a)
function transform(world: Group, t: ExitVariant, q: number) {
  const pivot = v(t.pivot)
  const roll = new Matrix4().makeRotationAxis(v(t.axis).normalize(), (q * Math.PI) / 2)
  const spin = new Matrix4()
    .makeTranslation(pivot)
    .multiply(roll)
    .multiply(new Matrix4().makeTranslation(pivot.negate()))
  return world.matrixWorld.clone().multiply(spin).multiply(world.matrixWorld.clone().invert())
}

// A mated PWM junction is a physical obstacle in the solver. All shell
// details remain within its envelope, including the small locking ridge.
function junction(j: NonNullable<ExitVariant['joint']>) {
  const [w, h, d] = j.size
  const x = v(j.axes[0]),
    y = v(j.axes[1])
  const z = x.clone().cross(y)
  const group = new Group()
  group.name = 'pwm-joint/' + j.slot
  group.position.fromArray(j.center)
  group.quaternion.setFromRotationMatrix(new Matrix4().makeBasis(x, y, z))
  const a = new MeshStandardMaterial({ color: 0x212227, roughness: 0.67 })
  const b = new MeshStandardMaterial({ color: 0x343539, roughness: 0.55 })
  const block = (
    sx: number,
    sy: number,
    sz: number,
    dx: number,
    dy: number,
    dz: number,
    material: MeshStandardMaterial,
  ) => {
    const part = new Mesh(new BoxGeometry(sx, sy, sz), material)
    part.position.set(dx, dy, dz)
    part.castShadow = part.receiveShadow = true
    group.add(part)
  }
  block(w * 0.57, h - 0.8, d, -w * 0.215, -0.4, 0, a)
  block(w * 0.43, h - 1.6, d - 0.6, w * 0.285, -0.4, 0, b)
  block(w * 0.45, 0.8, d * 0.48, -w * 0.08, h * 0.5 - 0.4, 0, b)
  return group
}

// Rolls are defined in the same assembly millimetres as installed outlets.
// Move the pivot parent exactly once, even when multiple meshes describe a
// single rotor. The shaft's own local rotation and its speed are unchanged.
export function applyFanTurns(
  world: Group,
  mounts: { id: string; node: Object3D }[],
  undo: MatrixUndo[],
  turns?: ExitVariant[],
  holder?: Group,
  motors: Motor[] = [],
) {
  if (!turns?.length) return
  const wires = holder?.getObjectByName('installed-wires')
  const moved = new Set<Object3D>(),
    saved = new Set(undo.map((item) => item.node))
  const active = new Map(motors.map((m) => [m.node, m]))
  const joined = new Set<string>()
  world.updateMatrixWorld(true)
  for (const t of turns) {
    if (t.joint && wires && !joined.has(t.slot)) {
      wires.add(junction(t.joint))
      joined.add(t.slot)
    }
    const delta = t.delta ?? t.quarter
    if (!delta || !t.quarters.includes(t.quarter)) continue
    const move = transform(world, t, delta)
    const parts = new Set(t.parts.map((s) => s.toLowerCase()))
    const install = (node: Object3D) => {
      if (!node.parent || moved.has(node)) return
      for (let p: Object3D | null = node.parent; p; p = p.parent) if (moved.has(p)) return
      // Loop/height remounts have already registered the unmounted matrix.
      if (!saved.has(node)) {
        undo.push({ node, base: node.matrix.clone() })
        saved.add(node)
      }
      node.matrix.copy(node.parent.matrixWorld).invert().multiply(move).multiply(node.matrixWorld)
      node.matrix.decompose(node.position, node.quaternion, node.scale)
      const motor = active.get(node)
      if (motor) motor.base.copy(node.quaternion)
      node.updateMatrixWorld(true)
      moved.add(node)
    }
    for (const { id, node } of mounts) {
      if (id !== t.role) continue
      if (t.standalone) {
        if (node.userData.seat === t.slot) install(node)
        continue
      }
      if (node.userData.seat) continue
      node.traverse((part) => {
        const id: string = part.userData.mountedRotor?.owner || part.userData.partscopeId || part.name
        if (id && parts.has(id.toLowerCase())) install(part)
      })
    }
  }
}
