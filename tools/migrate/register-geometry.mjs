// Align the installed expansion slot, locking pieces, solder and diagrams.
// Produces a staging directory. Review before applying with apply-inspection.
import { ModelStore } from '@partscope/store'
import { resolve, join } from 'node:path'
import { parseArgs } from 'node:util'
import { writeFileSync, mkdirSync, existsSync } from 'node:fs'
import assert from 'node:assert/strict'
import { editing, round, sha, Range, shells } from './board-geometry.mjs'
import { refineHardware } from './board-hardware.mjs'
import { registerPosts } from './board-posts.mjs'
import { registerContacts } from './board-contact.mjs'
import { boardFit } from '../../apps/workshop/engine/stock/board-fit.mjs'
import { clean } from './board-surface.mjs'
const registry = [
  {
    id: 'unify-x',
    version: '1.0.2',
    inputSha: 'a704d5943f19d9db225c5408732613c70c67817577d5aa72219398823e95dc61',
    move: {},
  },
  {
    id: 'z890-xtreme',
    version: '1.0.1',
    inputSha: 'fd4c0e3b21b7dbe32b667b89d21529fdeace190f2118370f12b794055dc076e3',
    move: {
      PCIEX16: ['PEG_BRACES', 'EZ_RELEASE'],
      PCIEX8: [],
      PCIEX4: [],
    },
  },
  {
    id: 'tachyon-ice',
    version: '1.0.1',
    inputSha: 'f11f3e8bdfac60bd669dfa49506e735de35ac69cb21b94a095788ae17c714943',
    move: {
      PCIEX16: ['PEG_BRACES'],
      PCIEX8: ['PEG_LOWER_1', 'PEG_LOWER_2', 'PEG_LOWER_3', 'PEG_LOWER_4', 'PEG_OVAL_1', 'PEG_OVAL_2'],
    },
  },
  {
    id: 'edition-20',
    version: '1.0.1',
    inputSha: 'eaa2d8b387ec22575301c08851b20e500e9bdf149c5e133f8b6457287e906fab',
    move: {
      PCIE1: ['Q_DOG_1'],
      PCIE2: ['Q_DOG_2'],
    },
  },
  {
    id: 'x14sra-t-e5b73e31f72c41',
    version: '1.0.2',
    inputSha: '8de400ea3a5d4c2d1e655dde3fc436fec8ea5da334380501a5a9391c2c09478f',
    move: {
      slot6: ['solder-slot6', 'slot6-arm', 'slot6-latch'],
      slot4: ['solder-slot4'],
      slot3: ['solder-slot3', 'slot3-arm', 'slot3-latch'],
      slot1: ['solder-slot1'],
    },
    split: 'pci-joints',
  },
  {
    id: 'romed4id-2t',
    version: '1.0.1',
    inputSha: 'c752b653114f92f8cef9bcb10dbc1aab99c454a87e8e3b74560613efcfe681ec',
    move: {
      pcie7: [],
    },
    split: 'tail-dimm',
  },
  {
    id: 'meg-x870e-godlike-max-1091a12401c045',
    version: '1.0.1',
    inputSha: 'b5e69551a6c3869f608aa33d40c4f4cf1fe8251e38d23bf419cb156a3dcdc57f',
    move: {
      PCI_E1: ['CLIP1'],
      PCI_E2: ['CLIP2'],
      PCI_E3: [],
    },
    split: 'PCI_TAILS',
  },
  {
    id: 'mpg-z890i-edge-ti-wifi',
    version: '1.0.2',
    inputSha: 'f1ad966829d3ea891a4951d33b266e94dbfab6eb967399e61e0ac555aa6309c0',
    move: {
      PCI_E1: ['PEG_LOCK'],
    },
  },
  {
    id: 'b850m-aorus-stealth-ice',
    version: '1.0.1',
    inputSha: '245a65572c5d9f6b0d57b0e23e7091e5826619e1906a435a6a605094d57a6bad',
    move: {},
  },
  {
    id: 'rog-crosshair-x670e-gene',
    version: '1.0.1',
    inputSha: '0efe8816f09cdc07eeb0759d088d5f0549862b7421aa5b22514a412940d6ba32',
    move: {},
  },
  {
    id: 'z890m-force-duo-x-wifi7',
    version: '1.0.0',
    inputSha: '9d0cbcb2289d759e2a1fced33df899f743cb7b699860079e890d8df965a61f24',
    move: {
      PCIEX16: ['PCIEX16_LOCK'],
      PCIEX4: ['PCIEX4_LOCK'],
    },
  },
]
const cem = 'https://whycan.com/files/members/1761/PCIe_CEM_SPEC_R4_V9_12072018_NCB.pdf#page=159'
const { values, positionals } = parseArgs({ options: { out: { type: 'string' } }, allowPositionals: true })
assert.ok(values.out, '--out <empty directory> [board ID ...]')
const root = resolve(values.out)
const db = new ModelStore()
const add = (a, d) => round(a.map((v, j) => v + d[j]))
function displace(b, name, d) {
  const n = b.nodes.get(name),
    c = b.components.get(name)
  assert.ok(n && c && !n.matrix, name + ' expected a top-level owner')
  const local = b.deltaLocal(d)
  n.translation = (n.translation || [0, 0, 0]).map((v, k) => v + local[k] / 1000)
  const delta = [local[0], -local[1], local[2]]
  c.center = add(c.center, delta)
  const part = b.profile.parts.find((q) => q.id === name)
  if (part?.anchor) part.anchor = add(part.anchor, delta)
  return delta
}
function redirect(b, owner, old, delta) {
  const profile = b.profile,
    trace = profile.parts.find((q) => q.id === owner)?.trace,
    changed = []
  for (let [role, group] of Object.entries(profile.wires || {}))
    for (let link of group) {
      if (role !== trace && link.id !== owner) continue
      let count = 0
      for (let path of link.paths || []) {
        const point = path.at(-1)
        if (!point || ![0, 1].every((k) => Math.abs(point[k] - old.center[k]) <= old.size[k] * 0.5 + 2))
          continue
        for (let j = 1; j < path.length; j++) {
          const weight = Math.max(0, 1 - (path.length - 1 - j) / 3)
          for (let k = 0; k < 2; k++) path[j][k] = +(path[j][k] + delta[k] * weight).toFixed(6)
        }
        count++
      }
      if (count) changed.push({ role, count })
    }
  return changed
}
function refreshBounds(b, name, d = [0, 0, 0]) {
  const r = new Range()
  for (let p of b.roots[name]) {
    let box = p.bounds()
    r.add(b.toViewer(add(box.hi, d)))
    r.add(b.toViewer(add(box.lo, d)))
  }
  const item = b.components.get(name),
    part = b.profile.parts.find((c) => c.id === name)
  if (!item) return
  const before = item.center.slice()
  item.size = round(r.size)
  item.center = round(r.center)
  if (part?.anchor)
    part.anchor = add(
      part.anchor,
      item.center.map((d, i) => d - before[i]),
    )
}
function solder(b, name, plans) {
  const counts = {}
  // Several historic exports combined solder and vias for unrelated slots
  // in a single primitive. Translate each connected component as a rigid part.
  for (let p of b.roots[name]) {
    for (let s of shells(p)) {
      const y = s.r.center[1]
      const q = plans.reduce((a, c) => (Math.abs(y - c.old[1]) < Math.abs(y - a.old[1]) ? c : a))
      if (Math.abs(y - q.old[1]) > 4) {
        assert.equal(name, 'tail-dimm')
        continue
      }
      assert.ok(s.r.size[1] < 2)
      for (let i of s.verts) p.setPoint(i, add(p.point(i), q.d))
      counts[q.id] = (counts[q.id] || 0) + 1
    }
    p.pos.bounds()
  }
  for (let q of plans) assert.ok(counts[q.id], name + ': no solder for ' + q.id)
  refreshBounds(b, name)
  return counts
}
function adjust(b, row) {
  const slots = b.info.expansionSlots || [{ id: b.profile.targets.peg, position: 1, mechanical: 16 }]
  const changes = []
  for (let [id, children] of Object.entries(row.move)) {
    const seat = b.frame.seats[id],
      slot = slots.find((s) => s.id === id)
    const offset = { 4: 5, 8: 13.5, 16: 30 }[slot.mechanical]
    assert.ok(offset)
    const old = seat.at.slice()
    // A 40-contact receptacle has a 0.01 mm difference from the nominal
    // contact datum. Keep the measured key location as the primary reference.
    const target = round([
      57.1 + offset + (slot.mechanical === 4 ? 0.01 : 0),
      162.26 + (slot.position - 1) * 20.32,
      old[2],
    ])
    const d = round(target.map((v, j) => v - old[j]))
    assert.ok(Math.hypot(...d) < 2)
    const part = structuredClone(b.components.get(id)),
      delta = displace(b, id, d)
    for (let child of children) displace(b, child, d)
    const links = redirect(b, id, part, delta)
    changes.push({ id, old, target, d, links, children })
    seat.at = target
    slot.detail =
      '以 PCB 左上角为装机原点，按 PCIe CEM 4.0 草案图 86、87 配准。防呆键距后缘约 57.10 mm，第 ' +
      slot.position +
      ' 个后窗的槽中心距板顶 ' +
      target[1].toFixed(2) +
      ' mm。卡边基准高度 ' +
      target[2].toFixed(3) +
      ' mm。槽宽与电气通道按主板资料分别登记。装配位置为工程重建，非实物公差。'
  }
  const split = row.split ? solder(b, row.split, changes) : {}
  return { changes, split }
}
const asJSON = (dir, name, value) =>
  writeFileSync(join(dir, name + '.json'), JSON.stringify(value, null, 2) + '\n')
function run(row) {
  const id = row.id,
    dir = join(root, id)
  assert.ok(!existsSync(dir), 'choose a fresh staging directory for ' + id)
  const b = editing(db, id)
  assert.equal(b.m.version, row.version)
  assert.equal(b.inputSha, row.inputSha)
  const extra = [],
    surface = clean(b)
  assert.equal(surface.left.length, 0, JSON.stringify(surface.left))
  for (let q of surface.edits) if (q.sweep) refreshBounds(b, q.name)
  const { changes, split } = adjust(b, row)
  const { repairs, remarks, links } = refineHardware(b, changes, refreshBounds)
  // The hardware pass uses immutable input-space vertices and an explicit
  // owner displacement. Refresh that cached mapping for the contact combs.
  for (const { id: key, d } of changes)
    for (const part of b.roots[key]) {
      for (let i = 0; i < 3; i++) part.world.elements[12 + i] += d[i]
      part.inv.copy(part.world).invert()
    }
  const contacts = registerContacts(b, registry.indexOf(row))
  for (const {
    id: key,
    range,
    pcbZ,
    floor,
    peak,
    finger,
    contacts: count,
    springPrimitive,
  } of contacts.slots) {
    b.frame.seats[key].engagement = { range, pcbZ, floor, peak, finger, count, springPrimitive }
    refreshBounds(b, key)
  }
  const posts = registerPosts(b, refreshBounds)
  b.info.mount = boardFit(b.data, b.profile, b.info)
  b.info.mount.thickness = posts.thickness
  b.info.mount.compactThickness = posts.compactThickness
  assert.ok(
    b.info.mount?.holes?.length && b.info.mount.peg && b.info.mount.cpu,
    'registration missing for ' + id,
  )
  extra.push(
    ...remarks,
    ...contacts.remarks,
    ...posts.remarks,
    '按装入机箱后的朝向更新铜柱、主槽及外廓坐标。',
  )
  const bytes = b.write(),
    sha256 = sha(bytes),
    updates = [b.rep, 'assembly']
  const baseSha = Object.fromEntries(updates.map((k) => [k, sha(b.read(k))]))
  const data = b.data
  for (let k of ['hash', 'assetId']) {
    if (data[k] && b.inputSha.startsWith(data[k])) data[k] = sha256.slice(0, data[k].length)
  }
  const remark = changes.length
    ? '按主板安装方向对齐 PCIe 插槽、防呆键、相邻锁件与通道图，复查显卡和扩展卡插合。'
    : '复核 PCIe 插合，保留已对准的插槽和卡边基准。'
  const note = remark + extra.join('') + '复核实体绕序、倒角、端面法线和微型触点。模型尺寸用于装机预览。'
  const checks = {
    id,
    version: b.m.version,
    inputSha: b.inputSha,
    sha256,
    updates,
    baseSha,
    note,
    links: [cem, ...links, ...contacts.links, ...posts.links],
  }
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'product.glb'), bytes)
  asJSON(dir, b.rep, b.v)
  asJSON(dir, 'assembly', b.a)
  asJSON(dir, 'checks', checks)
  asJSON(dir, 'report', { id, surface, changes, split, repairs, contacts, posts })
  console.log(id, changes.length, surface.edits.length, sha256.slice(0, 12))
}
try {
  for (let row of registry) if (!positionals.length || positionals.includes(row.id)) run(row)
} finally {
  db.close()
}
