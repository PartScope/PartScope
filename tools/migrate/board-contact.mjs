// Repair the socket inside its own component. Board coordinates are millimetres,
// +X into the chassis, +Y down the installed drawing and +Z away from the PCB.
// This module neither moves a slot nor chooses the seating depth of a card.
import assert from 'node:assert/strict'
import { Matrix3, Vector3 } from 'three'
import { pt, shells } from './board-geometry.mjs'
import { pciContact, pciGrid, pciSpring } from '../../apps/workshop/pcb/slot-x16.mjs'

const mm = (x) => +x.toFixed(5)
const exact = (a, b, t = 0.0004) => Math.abs(a - b) < t
const limits = (values) => [mm(Math.min(...values)), mm(Math.max(...values))]
const pinsPerSide = { 1: 18, 4: 32, 8: 49, 16: 82 }
const keyOffset = { 1: -2, 4: 5, 8: 13.5, 16: 30 }
const src = 'https://whycan.com/files/members/1761/PCIe_CEM_SPEC_R4_V9_12072018_NCB.pdf'
const matches = (size, [x, y, z]) =>
  (x == null || exact(size[0], x)) && exact(size[1], y) && exact(size[2], z)
const lone = (solids, predicate, what) => {
  const candidates = solids.filter(predicate)
  assert.equal(candidates.length, 1, what + ' requires a single matching solid')
  return candidates[0]
}
function editPosition(b, p) {
  b.own(p, ['POSITION'])
  return (s, op) => {
    for (const v of s.verts) p.setPoint(v, op(p.point(v)))
    p.pos.bounds()
  }
}
// Keep the lower face and both chamfers. Moving the top shoulder as one
// preserves the vertical side normals as well as the bevel angles.
function stop(b, s, z) {
  const { part: p, r } = s
  const d = z - r.hi[2]
  if (Math.abs(d) > 0.00002) editPosition(b, p)(s, ([x, y, h]) => [x, y, h > r.center[2] ? h + d : h])
  const heights = s.verts.map((v) => p.point(v)[2]).filter((v) => v > z - 0.01)
  assert.ok(heights.length >= 4, 'missing rigid stop surface')
  return limits(heights)
}
// Old housing moulds used an extra 2.82 pitches after B11. Re-register
// the comb, fixed receptacle and solder toe together with each leaf.
// Never fill the unpopulated rows of a short-lane full-length socket.
function comb(b, solids, grid, y, n) {
  const items = [
    { shape: [0.193, 1.02, 3.32], offset: 0.497, rows: grid.length, shift: 0.12 },
    { shape: [0.63, 0.63, 2.04], offset: 0, rows: n },
    { shape: [0.5, 0.95, 0.22], offset: 0, rows: n },
  ]
  const changed = new Set()
  for (let { shape, offset, rows, shift = 0 } of items) {
    const group = solids.filter((s) => matches(s.r.size, shape))
    for (let sign of [-1, 1]) {
      const row = group
        .filter((s) => sign * (s.r.center[1] - y) > 0)
        .sort((a, b) => a.r.center[0] - b.r.center[0])
      assert.equal(row.length, rows, 'legacy socket blade support count ' + shape)
      for (let [i, s] of row.entries()) {
        let p = s.part
        if (!changed.has(p)) {
          b.own(p, ['POSITION'])
          changed.add(p)
        }
        const dx = grid[i] + offset - s.r.center[0]
        assert.ok(Math.abs(dx) < 0.48, 'misaligned legacy pin')
        for (let v of s.verts) {
          const [u, j, h] = p.point(v)
          p.setPoint(v, [u + dx, j + sign * shift, h])
        }
      }
    }
  }
  for (let p of changed) p.pos.bounds()
  return { guides: 2 * grid.length, backs: 2 * n, tails: 2 * n }
}
// Invert the actual node transform, including the GLB reflection. A
// position maps with M^-1 and a surface normal maps with M^T. Generate
// winding in the local mesh, prior to the viewer's transforms.
function leaves(b, p, grid, y, z) {
  assert.deepEqual(Object.keys(p.p.attributes).sort(), ['NORMAL', 'POSITION'])
  assert.ok(p.idx && !p.p.targets, 'expected indexed, static gold contacts')
  const output = [],
    normals = [],
    indices = []
  const localNormal = new Matrix3().setFromMatrix4(p.world).transpose()
  const stamp = {
    quad(a, c, d, e, normal) {
      const k = output.length / 3
      const n = new Vector3(...normal).applyMatrix3(localNormal).normalize()
      const q = [a, c, d, e].map(([x, off, w]) => pt([x, y + off, z + w], p.inv))
      const origin = new Vector3(...q[0]),
        cross = new Vector3(...q[1]).sub(origin).cross(new Vector3(...q[3]).sub(origin))
      assert.ok(cross.lengthSq() > 0 && Math.abs(cross.normalize().dot(n)) > 0.9999, 'collapsed stamp')
      for (let xyz of q) {
        output.push(...xyz)
        normals.push(n.x, n.y, n.z)
      }
      if (cross.dot(n) > 0) indices.push(k, k + 1, k + 2, k, k + 2, k + 3)
      else indices.push(k, k + 2, k + 1, k, k + 3, k + 2)
    },
  }
  for (let sign of [-1, 1]) for (let x of grid) pciSpring(stamp, x, sign)
  b.own(p, ['POSITION', 'NORMAL', 'indices'])
  b.replace(p.p.attributes.POSITION, output)
  b.replace(p.p.attributes.NORMAL, normals)
  b.replace(p.p.indices, indices)
  // Measure the serialized flanks, not their parametric inputs.
  const peaks = [],
    centres = [],
    reach = [],
    count = grid.length * 2
  const size = p.pos.count / count
  for (let j = 0; j < count; j++) {
    let low = Infinity,
      high = -Infinity
    for (let i = size * j; i < size * (j + 1); i++) {
      let [x, v, h] = p.point(i)
      if (Math.abs(Math.abs(v - y) - pciContact.halfPad) > 0.00004) continue
      low = Math.min(low, x)
      high = Math.max(high, x)
      reach.push(Math.abs(v - y))
      peaks.push(h)
    }
    assert.ok(exact(high - low, 0.324), 'spring nose width changed')
    centres.push((high + low) * 0.5 - grid[j % grid.length])
  }
  return { peak: limits(peaks), halfGap: limits(reach), offsetX: limits(centres) }
}
function registerSlot(b, s) {
  const { id, mechanical, position } = s
  const [seatX, y, registeredZ] = b.frame.seats[id].at,
    key = seatX - keyOffset[mechanical]
  const grid = pciGrid(key, pinsPerSide[mechanical])
  const parts = b.roots[id]
  const solids = parts.flatMap((part) => shells(part).map((e) => ({ ...e, part })))
  const base = lone(solids, (o) => matches(o.r.size, [null, 7.26, 2.86]), id + ' base')
  const datum = lone(
    solids,
    (o) => exact(o.r.size[1], 6.45) && Math.abs(o.r.center[0] - key) < 0.05,
    id + ' key',
  )
  assert.ok(exact(base.r.center[1], y) && exact(datum.r.center[1], y), id + ' centreline')
  // The factory stack starts 0.126 mm above the solder mask. The owner
  // named PCB also contains printing, plated lands or solder on some boards.
  const pcbZ = mm(base.r.lo[2] - 0.126)
  const stopBody = lone(
    solids,
    (o) => o.r.size[0] > 20 && exact(o.r.size[1], 4.63) && exact(o.r.lo[2] - pcbZ, 2.93),
    id + ' floor',
  )
  const old = exact(stopBody.r.size[2], 0.184)
  const lead = solids.filter(
    (o) =>
      matches(o.r.size, old ? [0.296, 0.49, 5.54] : [0.324, 1.054, 7.399]) ||
      (!old && matches(o.r.size, [0.324, 1.055, 7.541])),
  )
  assert.ok(lead.length > 0 && lead.every((o) => o.part === lead[0].part), 'unknown contact form ' + id)
  const pin = lead[0].part,
    n = lead.length / 2
  assert.equal(
    lead.reduce((c, o) => c + o.faces.length * 3, 0),
    pin.idx.count,
    'gold material also contains unrelated geometry',
  )
  assert.ok(Number.isInteger(n) && n > 0 && n <= grid.length, id + ' physical contact count')
  for (let sign of [-1, 1]) assert.equal(lead.filter((q) => sign * (q.r.center[1] - y) > 0).length, n)
  const oldOffsets = lead
    .filter((o) => o.r.center[1] > y)
    .map((o) => o.r.center[0])
    .sort((a, b) => a - b)
    .map((x, i) => x - grid[i])
  assert.ok(
    oldOffsets.every((q) => Math.abs(q) < 0.48),
    'unrecognised contact shift ' + id,
  )
  const before = { floorZ: mm(stopBody.r.hi[2]), offsetX: limits(oldOffsets) }
  const floorZ = mm(pcbZ + pciContact.floor),
    peakZ = mm(floorZ + pciContact.wipe)
  const floor = stop(b, stopBody, floorZ)
  const supports = old ? comb(b, solids, grid, y, n) : undefined
  const { peak, halfGap, offsetX } = leaves(b, pin, grid.slice(0, n), y, pcbZ)
  // 2.40 is the nominal lower edge of a short pad in Fig. 37. The
  // current WF/FE stock starts at 2.60. Keep the conservative common
  // segment here and let a separate test check each blade and housing.
  const finger = [2.6, 5.6]
  const range = [mm(Math.max(floor[1], peak[1] - finger[1])), mm(peak[0] - finger[0])]
  assert.ok(range[0] <= range[1])
  return {
    id,
    mechanical,
    position,
    pcbZ,
    floorZ,
    peakZ,
    registeredZ,
    floor,
    peak,
    springPrimitive: pin.i,
    range,
    finger,
    contacts: 2 * n,
    grid: [mm(grid[0]), mm(grid[n - 1])],
    key: mm(key),
    pitch: 1,
    halfGap,
    offsetX,
    before,
    supports,
  }
}
export function registerContacts(board, index) {
  const items = board.info.expansionSlots || [{ id: board.profile.targets.peg, position: 1, mechanical: 16 }]
  const slots = items.map((s) => registerSlot(board, s))
  const remarks = [
    '按 PCIe CEM 4.0 草案图 33、35、37 校对板面至槽腔底、触簧峰高及键槽两侧 1 mm 间距。触簧形状为工程重建，保留原有装针数量。插入范围仅表示槽底和触点投影，卡体、挡片及机箱需另检。',
  ]
  return { index, slots, remarks, links: [src + '#page=90', src + '#page=92', src + '#page=94'] }
}
