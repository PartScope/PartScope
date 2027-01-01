import type { RoutingWorld, RadiatorDisplay, RouteReport } from '@partscope/fit/types'
import { isMesh } from '../objects.ts'
import { FlexPath } from '@partscope/fit/flex'
import * as T from 'three'
import { solveFlexible } from '@partscope/fit/flex'

const v = (...a: number[]) => new T.Vector3(...a)
export function radiatorKit(parts: ReadonlyMap<string, T.Object3D>, anchor?: T.Vector3) {
  const rad = parts.get('radiator')
  if (!rad || !anchor) return
  const origin = anchor
  // Keep the manufacturer's assembly intact, including fan motors and blades.
  const bank = [
    rad,
    parts.get('fan-frames'),
    ...Array.from(parts)
      .filter(([k]) => /^impeller-\d+$/.test(k))
      .map(([, o]) => o),
  ].filter((p) => p != null)
  const tubes = Array.from(parts)
    .filter((entry): entry is [string, T.Mesh<T.TubeGeometry>] => {
      const [k, t] = entry
      return (
        isMesh(t) &&
        t.geometry instanceof T.TubeGeometry &&
        /^fep \d+$/.test(k) &&
        t.geometry?.type === 'TubeGeometry' &&
        !!t.geometry?.parameters?.path
      )
    })
    .map(([, mesh]) => {
      const { path, radius, tubularSegments, radialSegments } = mesh.geometry.parameters
      const from = path.getPoint(0).add(mesh.position),
        to = path.getPoint(1).add(mesh.position)
      return {
        mesh,
        radius,
        from,
        to,
        fromAxis: path.getTangent(0),
        toAxis: path.getTangent(1).negate(),
        tubularSegments,
        radialSegments,
        length: path.getLength(),
      }
    })
  if (!tubes.length) return
  const box = new T.Box3().setFromObject(rad, true)
  const top = box.getCenter(v())
  top.z = box.min.z
  const rest = bank.map((o) => o.position.clone())
  let last = '',
    reports: RouteReport[]
  function display(
    { center, rot, roof }: Parameters<RadiatorDisplay>[0],
    space: RoutingWorld = {},
    maxBendDegPer10?: number,
  ) {
    const key = JSON.stringify([center, rot, roof, space, maxBendDegPer10])
    if (last === key) return reports
    const at = (p: T.Vector3) => p.clone().sub(origin).applyQuaternion(rot).add(center)
    const inverse = rot.clone().invert()
    const delta = roof.clone().sub(at(top)).applyQuaternion(inverse)
    for (const [i, o] of bank.entries()) o.position.copy(rest[i]!).add(delta)
    const lines = tubes
      .map((t) => ({
        id: t.mesh.name,
        kind: 'gpu-hose',
        from: at(t.from),
        to: at(t.to.clone().add(delta)),
        fromAxis: t.fromAxis.clone().applyQuaternion(rot).toArray(),
        toAxis: t.toAxis.clone().applyQuaternion(rot).toArray(),
        length: t.length,
        radius: t.radius,
        maxBendDegPer10,
      }))
      .map((t) => ({ ...t, from: t.from.toArray(), to: t.to.toArray() }))
    const solved = solveFlexible(lines, space)
    for (const [i, { mesh, radius, tubularSegments, radialSegments }] of tubes.entries()) {
      const path = solved[i]?.path
      mesh.visible = !!path
      if (!path) continue
      if (!(path instanceof FlexPath)) throw new Error('Expected fitted radiator curve')
      const transform = new T.Matrix4()
        .makeRotationFromQuaternion(inverse)
        .setPosition(origin.clone().sub(mesh.position).sub(center.clone().applyQuaternion(inverse)))
      const updated = new T.TubeGeometry(
        path.local(transform),
        tubularSegments,
        radius,
        radialSegments,
        false,
      )
      mesh.geometry.dispose()
      mesh.geometry = updated
    }
    last = key
    reports = solved.map((s) => s.report)
    return reports
  }
  // A previously previewed spec-only case may have shifted this bank.
  // Restore the recipe before attaching the measured parts to a real rail.
  display.reset = () => {
    if (!last) return
    for (const [i, o] of bank.entries()) o.position.copy(rest[i]!)
    last = ''
  }
  return display
}
