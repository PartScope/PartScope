// Measured envelopes and source-specific topology for the SHA-locked board upgrades.
// Dimensions are in board drawing mm. Geometry is baked once, independent of the
// case, selected GPU and all later solver decisions.
import assert from 'node:assert/strict'
import { ExtrudeGeometry, Shape, Path, Matrix3, Vector3 } from 'three'
import { pt, Range, shells } from './board-geometry.mjs'

const vec = (p) => new Vector3(...p)
const plus = (a, d) => a.map((v, i) => v + d[i])
const minus = (a, d) => a.map((v, i) => v - d[i])
const zero = [0, 0, 0]
const axis = (n, m) => new Vector3(...n).transformDirection(m)
const scale = (v, a, b, c, d) => c + ((v - a) * (d - c)) / (b - a)
const after = (v, a, b, t) => (v <= a ? v : scale(v, a, b, a, t))
const before = (v, a, b, t) => (v >= b ? v : scale(v, a, b, t, b))
const height =
  (a, b, t) =>
  ([x, y, z]) => [x, y, after(z, a, b, t)]
const depth =
  (a, b, t) =>
  ([x, y, z]) => [x, after(y, a, b, t), z]
const shift =
  (...d) =>
  (v) =>
    plus(v, d)

// Apply the Jacobian of a local deformation to tangents and the inverse
// transpose to normals. Preserve split normals and handedness across UVs.
function deform(b, p, vert, d, f) {
  let tang = b.acc(p.p.attributes.TANGENT)
  let count = 0
  for (let i of vert) {
    const source = plus(p.point(i), d),
      q = f(source)
    if (q.every((v, j) => Math.abs(v - source[j]) < 1e-8)) continue
    if (!count) {
      b.own(p, ['POSITION', 'NORMAL', 'TANGENT'])
      tang = b.acc(p.p.attributes.TANGENT)
    }
    const J = new Matrix3()
    for (let k = 0; k < 3; k++) {
      const hi = source.slice(),
        lo = source.slice()
      hi[k] += 0.00001
      lo[k] -= 0.00001
      const diff = minus(f(hi), f(lo))
      for (let r = 0; r < 3; r++) J.elements[k * 3 + r] = diff[r] * 5e4
    }
    assert.ok(J.determinant() > 1e-5, 'folded mechanical surface')
    const N = J.clone().invert().transpose()
    const n = axis(p.normal.get(i), p.world).applyMatrix3(N).transformDirection(p.inv)
    p.normal.set(i, n.toArray())
    if (tang) {
      const t = tang.get(i),
        out = axis(t, p.world).applyMatrix3(J).transformDirection(p.inv)
      out.addScaledVector(n, -out.dot(n)).normalize()
      tang.set(i, [...out.toArray(), t[3]])
    }
    p.setPoint(i, minus(q, d))
    count++
  }
  return count
}

function streams(b, p) {
  b.own(p, ['indices', ...Object.keys(p.p.attributes)])
  const output = Object.fromEntries(Object.keys(p.p.attributes).map((k) => [k, []]))
  const index = [],
    remap = new Map()
  const list = Object.entries(output).map(([k, a]) => [k, a, b.acc(p.p.attributes[k])])
  const vertex = (data) => {
    const i = output.POSITION.length / 3
    for (let [key, a, ref] of list) {
      const values = data[key]
      assert.ok(values?.length === ref.dims, key)
      a.push(...values)
    }
    if (p.idx) index.push(i)
  }
  const raw = (i) => Object.fromEntries(list.map(([k, , ref]) => [k, ref.get(i)]))
  const keep = (j) => {
    const i = p.idx ? p.idx.arr[j] : j
    if (p.idx && remap.has(i)) index.push(remap.get(i))
    else {
      remap.set(i, output.POSITION.length / 3)
      vertex(raw(i))
    }
  }
  const save = () => {
    for (const [, a, ref] of list) b.replace(ref.i, a)
    if (p.idx) b.replace(p.idx.i, index)
  }
  return { keep, raw, vertex, save }
}

// A true prismatic profile. Give the two caps separate face normals and
// derive planar UVs from those same local axes. Do not smooth across the rim.
function prism(out, p, d, { outline, holes = [], start, end, dim = 0 }) {
  const shape = new Shape()
  function draw(path, coords) {
    for (let [i, [x, y]] of coords.entries()) path[i ? 'lineTo' : 'moveTo'](x, y)
    path.closePath()
  }
  draw(shape, outline)
  for (let hole of holes) {
    const path = new Path()
    draw(path, hole)
    shape.holes.push(path)
  }
  const body = new ExtrudeGeometry(shape, { depth: end - start, bevelEnabled: false })
  const { position: pos, normal: nor } = body.attributes
  const order = p.inv.determinant() < 0 ? [0, 2, 1] : [0, 1, 2]
  const permute = ([a, b, c]) => (dim === 0 ? [c, a, b] : dim === 1 ? [b, c, a] : [a, b, c])
  for (let j = 0; j < pos.count; j += 3) {
    const n = vec(permute([nor.getX(j), nor.getY(j), nor.getZ(j)]))
    const nn = n.clone().transformDirection(p.inv)
    const helper = Math.abs(n.z) > 0.9 ? new Vector3(0, 1, 0) : new Vector3(0, 0, 1)
    const u = helper.cross(n).normalize(),
      v = n.clone().cross(u)
    const t = u.clone().transformDirection(p.inv)
    for (let k of order) {
      const i = j + k,
        xyz = permute([pos.getX(i), pos.getY(i), pos.getZ(i) + start])
      out.vertex({
        POSITION: pt(minus(xyz, d), p.inv),
        NORMAL: nn.toArray(),
        TEXCOORD_0: [u.dot(vec(xyz)) / 8, v.dot(vec(xyz)) / 8],
        TANGENT: [...t.toArray(), p.inv.determinant() < 0 ? -1 : 1],
      })
    }
  }
  body.dispose()
}
function bridge(start, end, y, w, bottom, ceiling, top, gap = 1.1) {
  const lip = Math.min(0.26, (top - ceiling) * 0.2, (w - gap) * 0.25)
  return {
    start,
    end,
    outline: [
      [-w, bottom],
      [-w, top - lip],
      [-w + lip, top],
      [w - lip, top],
      [w, top - lip],
      [w, bottom],
      [gap, bottom],
      [gap, ceiling - lip],
      [gap - lip, ceiling],
      [lip - gap, ceiling],
      [-gap, ceiling - lip],
      [-gap, bottom],
    ].map(([a, z]) => [a + y, z]),
  }
}

// Cut each triangle at both fold lines, including UV islands and edge bevels.
// The upper and lower lands each keep their original normals. A vertical
// translation of a whole triangle spanning both lands would leave a diagonal
// reflection across the full heat spreader.
function foldLand(b, p, left, right, drop, select) {
  const out = streams(b, p),
    selected = new Set(shells(p).flatMap((s, i) => (select(s, i) ? s.faces : [])))
  const cut = (poly, where) => {
    const halves = [[], []]
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i],
        c = poly[(i + 1) % poly.length]
      const u = a.q[0] - where,
        v = c.q[0] - where
      if (u <= 0) halves[0].push(a)
      if (u >= 0) halves[1].push(a)
      if (u * v >= 0) continue
      const alpha = u / (u - v),
        mix = (l, h) => l.map((x, k) => x + (h[k] - x) * alpha)
      const data = Object.fromEntries(Object.keys(a.data).map((k) => [k, mix(a.data[k], c.data[k])]))
      const q = mix(a.q, c.q)
      q[0] = where
      const entry = { data, q }
      halves[0].push(entry)
      halves[1].push(entry)
    }
    return halves
  }
  function move({ q, data }, k) {
    const xyz = q.slice(),
      n = axis(data.NORMAL, p.world)
    const slope = k === 1 ? drop / (right - left) : 0
    xyz[2] -= k === 0 ? drop : k === 1 ? (right - q[0]) * slope : 0
    n.x -= slope * n.z
    n.transformDirection(p.inv)
    const result = { ...data, POSITION: pt(xyz, p.inv), NORMAL: n.toArray() }
    if (data.TANGENT) {
      const t = axis(data.TANGENT, p.world)
      t.z += slope * t.x
      t.transformDirection(p.inv)
      t.addScaledVector(n, -t.dot(n)).normalize()
      result.TANGENT = [...t.toArray(), data.TANGENT[3] < 0 ? -1 : 1]
    }
    return result
  }
  for (let j = 0; j < p.idx.count; j += 3) {
    if (!selected.has(j)) {
      for (let k = 0; k < 3; k++) out.keep(j + k)
      continue
    }
    const poly = [j, j + 1, j + 2].map((k) => ({ q: p.point(p.idx.arr[k]), data: out.raw(p.idx.arr[k]) }))
    const [low, rest] = cut(poly, left),
      [wall, high] = cut(rest, right)
    for (let [k, part] of [low, wall, high].entries()) {
      const data = part.map((v) => move(v, k))
      for (let i = 2; i < data.length; i++) {
        const tri = [data[0], data[i - 1], data[i]],
          points = tri.map((a) => vec(a.POSITION.map(Math.fround)))
        const plane = points[1].sub(points[0]).cross(points[2].sub(points[0]))
        if (plane.length() < 1e-14) continue
        // End chamfers of the folded strip end on a hard crease. The
        // original averaged side normal cannot be transported across this fold.
        if (k === 1 && p.i === 2) {
          plane.normalize()
          for (let a = 0; a < 3; a++) {
            const v = tri[a],
              values = { ...v, NORMAL: plane.toArray() }
            if (v.TANGENT) {
              const t = vec(v.TANGENT)
              t.addScaledVector(plane, -t.dot(plane)).normalize()
              values.TANGENT = [...t.toArray(), v.TANGENT[3]]
            }
            tri[a] = values
          }
        }
        for (let v of tri) out.vertex(v)
      }
    }
  }
  out.save()
}

export function refineHardware(b, changes, refresh) {
  const offsets = new Map(changes.flatMap((q) => [q.id, ...q.children].map((n) => [n, q.d])))
  const modified = new Set(),
    repairs = [],
    remarks = [],
    links = []
  function form(name, select, which = () => true) {
    const delta = offsets.get(name) || zero
    assert.ok(b.roots[name], name)
    let count = 0
    for (let p of b.roots[name]) {
      if (!which(p.i)) continue
      let before = count
      for (let [i, s] of shells(p).entries()) {
        const box = new Range()
        box.add(plus(s.r.lo, delta))
        box.add(plus(s.r.hi, delta))
        const f = select(p.i, i, box, p)
        if (f) count += deform(b, p, s.verts, delta, f)
      }
      if (count !== before) p.pos.bounds()
    }
    if (count) {
      modified.add(name)
      repairs.push({ name, vertices: count })
    }
  }
  const all = (name, f) => form(name, () => f)
  function replace(name, id, which, sections = []) {
    const p = b.roots[name][id],
      delta = offsets.get(name) || zero
    const ss = shells(p),
      cut = new Set(which.flatMap((i) => ss[i].faces)),
      out = streams(b, p)
    for (let j = 0; j < (p.idx || p.pos).count; j += 3) {
      if (cut.has(j)) continue
      for (let k = j; k < j + 3; k++) out.keep(k)
    }
    for (let profile of sections) prism(out, p, delta, profile)
    out.save()
    modified.add(name)
    repairs.push({ name, id, removed: which, sections: sections.length })
  }
  function moveChips(name, left, top, right, bottom, d) {
    form(name, (j, i, r) => {
      const [x, y] = r.center
      return x > left && y > top && x < right && y < bottom && r.size[0] < 5 && r.size[1] < 5
        ? shift(...d)
        : null
    })
  }
  const yOf = (name) => b.frame.seats[name].at[1]

  if (b.id === 'tachyon-ice') {
    for (let name of ['PCIEX16', 'PCIEX8']) {
      const yc = yOf(name)
      form(
        name,
        (j, i) => {
          if (j === 0 && i === 9) return shift(0, 0, -1.78)
          if (j === 12 && (i === 0 || i === 2)) {
            const dir = i === 0 ? -1 : 1
            return ([x, y, z]) => [x, yc + dir * scale((y - yc) * dir, 0.29, 6.41, 1.04, 6.41), z]
          }
          if (j === 13 && i === 2) return height(2.93, 7.21, 6.7)
          if (j === 15 && i === 0) return ([x, y, z]) => [before(x, 41.28, 43.6, 41.54), y, z]
        },
        (j) => [0, 12, 13, 15].includes(j),
      )
    }
    remarks.push('重新定位两组卡扣的横轴，恢复夹爪中间的板边通道。')
  }
  if (b.id === 'edition-20') {
    // These are the terminal dogs of the remote release, not solid inserts
    // in the path of the locating foot. The steel pull links run outside.
    for (let k of [1, 2]) {
      const dog = 'Q_DOG_' + k,
        y = yOf('PCIE' + k),
        dir = k === 1 ? 1 : -1
      replace(dog, 0, [0], [bridge(139.93, 141.14, y, 3.13, 10.965, 12.56, 14.05, 1.18)])
      const pinY = y + dir * 3.73
      const tail = [
        [pinY, 10.97],
        [pinY + dir * 0.85, 10.97],
        [pinY + dir * 0.85, 8.98],
        [pinY + dir * 1.44, 8.98],
        [pinY + dir * 1.44, 11.79],
        [y + dir * 3.13, 11.79],
        [y + dir * 3.13, 10.97],
      ]
      tail.shift()
      replace(
        dog,
        1,
        [0, 1],
        [
          { start: 140.13, end: 141.08, outline: tail },
          {
            start: 139.97,
            end: 140.95,
            outline: [
              [y - 0.64, 14.05],
              [y - 0.45, 14.37],
              [y + 0.45, 14.37],
              [y + 0.64, 14.05],
            ],
          },
        ],
      )
    }
    form('Q_RELEASE_LINK', (j, i, r) => {
      if (j !== 2 || i < 3 || i > 7) return
      if (i === 3 || i === 5) {
        const yy = i === 3 ? yOf('PCIE1') + 4.89 : yOf('PCIE2') - 4.89
        return ([x, y, z]) => [
          scale(x, r.lo[0], r.hi[0], 140.22, 141.78),
          yy + (y - r.center[1]) * 0.47,
          scale(z, r.lo[2], r.hi[2], 7.8, 8.98),
        ]
      }
      if (i === 4 || i === 6) {
        const yy = i === 4 ? yOf('PCIE1') + 4.89 : yOf('PCIE2') - 4.89
        return ([x, y, z]) => [x + (x < 142 ? -0.01 : 0), yy + (y - r.center[1]) * 0.47, z]
      }
      return shift(0, -1.2, 0)
    })
    form('PCIE_RELEASE_BAR', (j, i) =>
      i === 0 && (j === 2 || j === 3) ? ([x, y, z]) => [before(x, 142, 151, 144.93), y, z] : null,
    )
    remarks.push('重建显卡快拆传动末端，按双支点和避空槽还原锁钩。')
  }
  if (b.id.startsWith('x14sra-t-')) {
    for (let slot of ['slot6', 'slot3']) {
      const name = slot + '-latch'
      replace(name, 0, [2], [bridge(140.63, 144.92, yOf(slot), 2.66, 9.767, 12.6, 13.89, 1.17)])
      form(
        name,
        (j, i) => (j === 4 && i === 0 ? height(5.1, 8.45, 6.53) : null),
        (j) => j === 4,
      )
    }
    remarks.push('修正两个全长槽弹片的槽底和跨桥，卡尾落进两侧导轨之间。')
  }
  if (b.id === 'mpg-z890i-edge-ti-wifi') {
    form('PCI_E1', (j, i) =>
      (j === 1 && i === 4) || (j === 5 && i === 3)
        ? ([x, y, z]) => [after(x, 129.53, 132.17, 131.81), y, z]
        : null,
    )
    all('PEG_LOCK', height(9.7, 17.295, 15.19))
    // Return the inside flange of the folded I/O shield to the shield
    // envelope. Do not move the USB cutouts or the back panel artwork.
    form('IO_SHIELD', (j, i) =>
      j === 2 && i === 0 ? ([x, y, z]) => [after(x, -5.1, -3.29, -3.8), y, z] : null,
    )
    moveChips('SMT_RC_F', 125.5, 158.18, 128.6, 159.04, [0, -1.02, 0])
    remarks.push('调整后窗内折边、尾锁和邻近两颗贴片的焊位，保留外面板及端口坐标。')
  }
  if (b.id === 'z890m-force-duo-x-wifi7') {
    form(
      'PCIEX16',
      (j, i, r) =>
        r.hi[0] > 132 && r.hi[0] < 133 ? ([x, y, z]) => [after(x, 129.53, 132.57, 131.83), y, z] : null,
      (j) => j === 7 || j === 8,
    )
    for (let name of ['PCIEX16_LOCK', 'PCIEX4_LOCK']) all(name, height(11, 15.98, 15.2))
    moveChips('SMT_F4', 48.95, 218.4, 50.3, 219.11, [0, -0.1, 0])
    for (let k = 4; k < 8; k++) all('SATA3_' + k, height(0.12, 15.497, 12.73))
    form('IO_ARMOUR', (j, i, r) =>
      r.hi[1] <= 155 ? null : j === 6 ? depth(144, 157.64, 154.37) : depth(144, 158.51, 155.68),
    )
    links.push('https://www.gigabyte.cn/Motherboard/Z890M-FORCE-DUO-X-WIFI7')
    remarks.push(
      '按实拍投影分层校核后窗装甲压边及两组双层 SATA，端子、外壳和卡扣保持成组。保留 FORCE 高浮雕及其与大型散热器的净空风险。',
    )
  }

  if (b.id === 'z890-xtreme') {
    for (let name of ['PCIEX16', 'PCIEX8', 'PCIEX4']) {
      form(name, (j, i, r) => {
        // The thin steel sleeve uses a separate key. Keep both openings
        // concentric with the plastic insert under the folded lip.
        if (j === 7 && i === 0 && name === 'PCIEX4')
          return ([x, y, z]) => [
            x >= 54 && x <= 60 ? x - 1.061 : before(after(x, 129.53, 133.03, 131.86), 41.19, 44.67, 41.48),
            y,
            z,
          ]
        if (r.lo[0] > 142 && r.lo[0] < 143 && r.hi[0] > 146 && r.size[1] > 8)
          return ([x, y, z]) => [before(x, 142.61, 146.12, 144.97), y, z]
        if (r.lo[0] > 133.7 && r.lo[0] < 133.9 && r.size[1] < 4) return height(4.45, 8.09, 6.59)
        if (r.hi[0] > 132 && r.hi[0] < 133.23 && r.size[0] > 1.25)
          return ([x, y, z]) => [before(after(x, 129.53, 133.03, 131.86), 41.19, 44.67, 41.48), y, z]
        if (r.lo[0] > 130.4 && r.lo[0] < 130.6 && r.size[0] < 1.4 && r.lo[2] > 11.4) return shift(-0.65, 0, 0)
      })
    }
    // A removable cosmetic cover physically spans both lower sockets.
    for (let slot of b.info.expansionSlots) {
      if (['PCIEX4', 'PCIEX8'].includes(slot.id)) {
        slot.coverParts = ['AI_SHIELD']
        slot.detail += ' 插入前先卸下覆盖两个下槽的 AI TOP 磁吸饰板。'
      }
    }
    const undo = offsets.get('EZ_RELEASE').map((v) => -v)
    form('PEG_BRACES', (j) => (j === 0 ? shift(...undo) : null))
    form('EZ_RELEASE', (j, i, r) => (r.lo[0] > 240 ? shift(...undo) : null))
    all('TRAY_M2L_SB', depth(236, 258.01, 257.38))
    form('LEFT_BAR', (j, i, r) =>
      r.lo[1] >= 175.45
        ? ([x, y, z]) => [after(x, 6.3, 15.51, 13.53), y, scale(z, 8.65, 16.37, 2.18, 5.034)]
        : null,
    )
    for (let name of ['M2_STACK', 'PCH_SINK', 'ARM_LINK']) all(name, height(12.33, 16.46, 15.16))
    remarks.push('左侧压条在插槽区降低，保留上段与独立磁扣。下两槽使用时须移除 AI TOP 饰板。')
  }
  if (b.id === 'tachyon-ice') {
    for (let name of ['M2_SB_ARMOR', 'Z890', 'PCH_STUDS']) all(name, height(11.7, 16.61, 15.18))
    remarks.push('按扩展区限高校准两块散热件和固定柱的估计顶面。')
  }
  if (b.id.startsWith('meg-x870e-godlike-max-')) {
    const correctEnds = ([x, y, z]) => [before(after(x, 129.53, 132.99, 131.84), 41.21, 44.67, 41.5), y, z]
    form('PCI_E1', (j, i, r) => (r.hi[0] > 132 || r.lo[0] < 41.49 ? correctEnds : null))
    for (let k of [1, 2]) {
      const name = 'CLIP' + k,
        y = yOf('PCI_E' + k),
        short = k === 2
      form(name, (j, i) => {
        const pin = short ? j === 1 && i === 2 : j === 4 && i === 0
        if (pin)
          return ([x, y, z]) => [
            short ? before(x, 131.76, 137.96, 132.24) : x,
            y,
            scale(z, 6.71, 9.11, 4.5, 6.62),
          ]
        if (j === 1 && i >= (short ? 3 : 2) && i <= (short ? 6 : 5)) return shift(short ? 2.1 : 0, 0, 3.28)
        if (short && j === 0 && i === 0) return ([x, y, z]) => [after(x, 137.75, 140.8, 143.35), y, z]
        // The connecting arm was drawn into the adjacent low profile terminal.
        if (j === 5 && i === 0)
          return ([x, y, z]) => [x, y > 174 && y < 178 && x > 154 && x < 225 ? y + 1.11 : y, z]
      })
      replace(name, 0, [1], [bridge(140.02, short ? 143.19 : 145.57, y, 3.41, 4.2, 12.62, 14.6, 1.21)])
    }
    // The x4 housing has a full height key ahead of its contact bank.
    // The end of the removable M.2 cap wraps around that opening.
    form('COVER5', (j, i, r) =>
      r.lo[0] < 40 && r.hi[1] > 275
        ? ([x, y, z]) => {
            const w = Math.max(0, Math.min(1, (x - 20) / 16, (55 - x) / 14))
            const end = Math.max(0, Math.min(1, (y - 273) / 5, (298 - y) / 6))
            return [x - 5.4 * w * end, y, z]
          }
        : null,
    )
    for (let name of ['PCH_SINK', 'COVER5', 'PYRAMID', 'GODLIKE', 'TRI_LIGHT'])
      all(name, height(13.28, 17.38, 15.2))
    remarks.push('恢复两处释放锁的板边空间、过桥和传动杆，联动校准芯片组散热件、光层与字牌。')
  }

  if (b.id === 'b850m-aorus-stealth-ice') {
    // Scan and two oblique views of the bare / covered board. The triangular
    // heel is one pierced foot. It is not a plate suspended above the card.
    const heel = {
      dim: 2,
      outline: [
        [0.23, 155.07],
        [28.88, 155.07],
        [28.88, 155.23],
        [0.72, 181.06],
        [0.23, 181.06],
      ],
      holes: [
        [
          [5.2, 161.7],
          [10.8, 156.5],
          [14.2, 158.69],
          [23.4, 158.19],
          [5.7, 174.7],
        ],
      ],
    }
    replace('IO_HOOD', 5, [1, 2, 3, 4], [{ ...heel, start: 0.752, end: 4.996 }])
    replace('IO_HOOD', 7, [1, 2, 3, 4], [{ ...heel, start: 4.996, end: 5.085 }])
    replace(
      'IO_HOOD',
      6,
      [1],
      [
        {
          dim: 0,
          start: 0.71,
          end: 28.88,
          outline: [
            [154.92, 5.085],
            [155.63, 5.085],
            [155.63, 35.6],
            [155.48, 36.35],
            [154.92, 36.35],
            [154.92, 35.49],
          ],
        },
      ],
    )
    // Upper bright edge starts inside the stepped bend. Preserve the two
    // actual U slots in the left strip and move both quarter-turn posts with it.
    const shoulder = ([x, y, z]) => [
      x + Math.max(0, Math.min(1, (36 - x) / 20.16)) * (1.57 + 1.19 * (z - 10.462)),
      y,
      z,
    ]
    form('GUARD_EXT', (j, i, r) => {
      if ((j === 2 && (i === 4 || i === 5)) || (j === 4 && r.lo[0] < 17)) return shoulder
      if (j === 3) return ([x, y, z]) => [x, y, scale(z, 10.462, 11.494, 4.372, 5.066)]
      if (j === 7) return shift(0, 0, -6.09)
    })
    replace(
      'GUARD_EXT',
      6,
      [0],
      [
        {
          dim: 1,
          start: 172.73,
          end: 242.76,
          outline: [
            [10.66, 17.22],
            [10.66, 17.63],
            [12.79, 20.17],
            [12.93, 20.18],
            [12.93, 19.98],
          ],
        },
      ],
    )
    for (let i of [0, 1, 2])
      foldLand(b, b.roots.GUARD_EXT[i], 16.07, 17.32, 6.09, (s, k) => i !== 2 || k === 0 || k === 1)
    form('GUARD_LATCH', (j, i, r) =>
      r.hi[0] < 6
        ? ([x, y, z]) => [
            x,
            y,
            z <= 8.634
              ? scale(z, 0.045, 8.634, 0.045, 2.544)
              : z <= 10.462
                ? z - 6.09
                : scale(z, 10.462, 12.16, 4.372, 5.514),
          ]
        : null,
    )
    links.push(
      'https://www.ixbt.com/platform/gigabyte-b850m-aorus-stealth-ice-review.html',
      'https://download.gigabyte.com/FileList/Manual/mb_manual_b850m-aorus-stealth-ice_1002_e.pdf#page=4',
    )
    remarks.push(
      '参照同机位拆装图重建后窗折墙、三角脚和单开口。恢复下盖低位双 U 槽、两根短柱及向内折起的高台。折边和螺柱高度为照片估计。',
    )
  }
  for (let name of modified) refresh(b, name, offsets.get(name))
  return { repairs, remarks, links }
}
