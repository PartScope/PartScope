import { required } from './assertions.ts'
import assert from 'node:assert/strict'
import test from 'node:test'
import { zipSync } from 'fflate'
import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { readBoard } from '../engine/board.ts'
import { collect } from '../engine/collect.ts'
import { Library } from '../engine/library.ts'
import { sha } from '../engine/util.ts'
import { packFormat, extractBoardPack } from '../engine/cadpack.ts'
import { temporary } from './support.ts'
import { pcbText } from '../fixtures/target.ts'
import { vinaLink, accessOf } from '../lib/access.ts'
import { templates } from '../engine/queue.ts'
const raw = Buffer.from(String.raw`$HEADER
GENCAD 1.4
TESTCAD 4.2 IMPACT
$ENDHEADER
$PADS
PAD L1 RECTANGULAR -1
RECTANGLE 0 0 2 1
$ENDPADS
$SHAPES
SHAPE PK1
PIN 1 L1 7 12 TOP
PIN 2 L1 11 12 TOP
$ENDSHAPES
$COMPONENTS
COMPONENT U7_T
PLACE 200 500
LAYER TOP
DEVICE MCU
SHAPE PK1
COMPONENT U7_T
PLACE 200 500
LAYER TOP
DEVICE MCU
SHAPE PK1
$ENDCOMPONENTS
$DEVICES
DEVICE MCU
PART "TEST-PART"
$ENDDEVICES
$SIGNALS
SIGNAL TX0
NODE U7_T 1
SIGNAL NC
NODE U7_T 2
$ENDSIGNALS
`)
test('GenCAD IMPACT merges repeated components without double-applying the origin or inventing scale', () => {
  const b = readBoard(raw),
    p = b.parts[0]
  assert.equal(b.format, 'GenCAD · IMPACT')
  assert.equal(b.unit, 'raw')
  assert.ok(p != null)
  assert.equal(p.value, 'TEST-PART')
  assert.equal(required(required(p).pins[0]).shape, 'rect')
  assert.equal(p.x, 9)
  assert.equal(required(p).y, -12)
  assert.equal(required(p).w, 6)
  assert.deepEqual(b.nets, [{ name: 'TX0', pins: 1 }])
  assert.equal(required(required(p).pins[1]).net, '')
  assert.equal(b.counts.rawEntries, 2)
  assert.equal(b.counts.references, 1)
  assert.equal(b.level, 'netlist')
  assert.equal(b.routes.length, 0)
  assert.throws(() => readBoard(Buffer.from(raw.toString().replace('PLACE 200', 'PLACE 400'))), /坐标不一致/)
  const conflict = readBoard(
    Buffer.from(raw.toString().replace('$ENDSIGNALS', 'SIGNAL TX1\nNODE U7_T 1\n$ENDSIGNALS')),
  )
  assert.equal(conflict.counts.conflicting, 1)
  assert.equal(conflict.counts.nets, 0)
})
test('regular GenCAD follows placement, scale, and actual route records', () => {
  const b = readBoard(
    Buffer.from(
      raw.toString().replace('TESTCAD 4.2 IMPACT', 'UNITS MM').replace('PLACE 200 500', 'ROTATION 90') +
        '$ROUTES\nROUTE TX0\nLAYER TOP\nWIDTH 0.12\nLINE 188 507 200 510\n$ENDROUTES',
    ),
  )
  assert.equal(b.unit, 'mm')
  assert.equal(b.level, 'copper')
  assert.ok(b.routes[0] != null)
  assert.deepEqual(b.routes[0].points, [
    [188, -507],
    [200, -510],
  ])
  const a = required(b.parts[0]).pins[0]
  assert.equal(required(a).x, 188)
  assert.equal(required(a).y, -507)
})
test('KiCad positions, rotations, pad count, via layers, named nets, copper segments and mechanical drawings are distinct', () => {
  const b = readBoard(Buffer.from(pcbText()))
  assert.equal(b.counts.references, 16)
  assert.equal(b.counts.pads, 128)
  assert.equal(b.counts.segments, 60)
  assert.equal(b.counts.vias, 4)
  assert.equal(b.counts.nets, 8)
  assert.equal(required(b.parts.find((p) => p.ref === 'U2')).side, 'back')
  assert.ok(b.outline.length > 0)
  const ar = readBoard(
    Buffer.from(
      '(kicad_pcb (net 0 "") (net 1 "A") (footprint "QFP" (layer "B.Cu") (at 10 10 90) (property "Reference" "U1") (attr dnp) (pad "1" smd rect (at 2 0 90) (size .4 1) (net 0 "")) (pad "2" smd circle (at 3 0 0) (size .6 .6) (net 1 "A"))) (arc (start 10 7) (mid 11 8) (end 12 7) (layer "F.Cu") (width 0.1) (net 1)) (gr_arc (start 2 3) (mid 3 2) (end 4 3) (layer "Edge.Cuts")))',
    ),
  )
  assert.ok(ar.parts[0] != null)
  assert.equal(ar.parts[0].dnp, true)
  assert.equal(required(required(ar.parts[0]).pins[0]).net, '')
  assert.equal(required(ar.parts[0].pins[0]).w, 1)
  assert.equal(required(required(ar.parts[0]).pins[0]).y, 8)
  assert.ok(ar.routes[0] != null)
  assert.ok(ar.routes[0].points.some((p) => p[1] > 7.99))
  assert.ok(ar.outline[0] != null)
  assert.ok(ar.outline[0].points.some((p) => p[1] < 2.01))
  assert.deepEqual(ar.routes[0].points.at(-1), [12, 7])
  assert.throws(() => readBoard(Buffer.from('(kicad_pcb (')))
})
test('CSV positions alone are never treated as networks, Chinese headers and DNP are understood', () => {
  const pos = readBoard(
    Buffer.from('位号,面别,横坐标,纵坐标,型号,未装\nC1,背面,1,2,1nF,是\nU2,正面,7,4,X,1\n'),
  )
  assert.equal(pos.level, 'placement')
  assert.equal(pos.counts.pads, 0)
  assert.equal(required(pos.parts[0]).side, 'back')
  assert.equal(required(pos.parts[0]).w, 0)
  assert.equal(required(pos.parts[1]).dnp, true)
  const txt = 'Ref,Side,Pin,Net,X_mm,Y_mm,MPN\nR1,front,1,?,10,0,\nR1,front,2,GND,11,0,A1\n'
  const pins = readBoard(Buffer.from(txt))
  assert.equal(required(pins.parts[0]).value, 'A1')
  assert.equal(required(pins.parts[0]).x, 10.5)
  assert.equal(pins.counts.connectedPads, 1)
  assert.throws(() => readBoard(Buffer.from(txt.replace('front,2', 'back,2'))), /冲突/)
  assert.throws(() => readBoard(Buffer.from([0, 1, 2, 3])), /二进制/)
  assert.throws(() => readBoard(Buffer.from('<html>Login required</html>')), /未识别/)
})
test('a permitted single-board ZIP yields only the CAD plus archive provenance, never ambiguous members', async () => {
  const t = temporary(),
    lib = new Library(t.dir)
  try {
    const bytes = Buffer.from(zipSync({ 'board/main.cad': raw, 'ignored.txt': Buffer.from('local-only') }))
    const meta = { filename: 'file.cad.zip', origin: 'synthetic unit fixture', role: 'board' }
    const item = await collect(lib, bytes, meta)
    assert.ok(item.container != null)
    assert.equal(item.container.type, 'ZIP')
    assert.equal(item.container.member, 'main.cad')
    assert.equal(item.container.hash, sha(bytes))
    assert.equal(item.hash, sha(raw))
    assert.ok(item.board != null)
    assert.equal(item.board.counts.references, 1)
    assert.equal(lib.present(sha(bytes)), false)
    assert.throws(() => extractBoardPack(bytes, { ...meta, url: vinaLink }), /指纹/)
    assert.throws(
      () => extractBoardPack(Buffer.from(zipSync({ 'v1.cad': raw, 'v2.cad': raw })), meta),
      /多份/,
    )
    assert.throws(() => extractBoardPack(Buffer.from(zipSync({ '../outside.cad': raw })), meta), /异常/)
    assert.throws(() => extractBoardPack(Buffer.from(zipSync({ 'fake.cad': bytes })), meta), /嵌套/)
  } finally {
    lib.close()
    t.dispose()
  }
})
test('manufacturer and forum templates retain access requirements independently of saved sources', () => {
  const entries = required(templates().find((t) => t.id === 'rog')).links.filter((x) => x.role === 'board')
  assert.equal(required(required(accessOf(entries.find((x) => x.url === vinaLink))).sha).length, 64)
  assert.ok(entries.some((l) => accessOf(l)?.info.includes('15 条')))
  assert.ok(entries.some((l) => accessOf(l)?.label === 'Telegram'))
})
const seven = process.env['ProgramFiles'] && join(process.env['ProgramFiles'], '7-Zip', '7z.exe')
if (process.platform === 'win32' && seven && existsSync(seven))
  test('Windows native archive reader can unpack a locally generated single-member 7z file', () => {
    const t = temporary()
    try {
      writeFileSync(join(t.dir, 'PS04.cad'), raw)
      const r = spawnSync(seven, ['a', '-t7z', 'sample.7z', 'PS04.cad'], { cwd: t.dir, windowsHide: true })
      assert.equal(r.status, 0)
      const bytes = readFileSync(join(t.dir, 'sample.7z'))
      assert.equal(packFormat(bytes), '7Z')
      assert.equal(sha(required(extractBoardPack(bytes, {})).body), sha(raw))
    } finally {
      t.dispose()
    }
  })
const local = process.env.PARTSCOPE_TEST_CAD
if (local)
  test('external CG14745BS reference read-only regression', () => {
    const bytes = readFileSync(local),
      b = readBoard(bytes)
    assert.equal(sha(bytes), '5a02e95cbd233138b3b5e813c59223e46b7879367bb2dfcf309e2ad0eb9ba338')
    assert.deepEqual(
      [
        b.counts.references,
        b.counts.pads,
        b.counts.connectedPads,
        b.counts.unlabelled,
        b.counts.nets,
        b.counts.segments,
      ],
      [2768, 12918, 12813, 816, 1855, 0],
    )
    const found = b.parts.flatMap((p) =>
      p.pins.filter((x) => x.net === 'FBA_D_33').map((x) => p.ref + '/' + x.num),
    )
    assert.deepEqual(found.sort(), ['G1_T/BA59', 'M1_T/A7'])
    const chips = b.parts.filter((x) => /^M[1-8]_T$/.test(x.ref))
    assert.equal(chips.length, 8)
    assert.ok(chips.every((x) => x.value.includes('K4VAF325ZC-SC32')))
    const fix = b.parts.filter((p) => /SCREW/.test(p.ref))
    assert.equal(fix.length, 22)
    assert.equal(new Set(fix.map((m) => m.x + '/' + m.y)).size, 11)
  })

// Single uncompressed RAR4 test vector containing only our two-pin circuit.
// Field layout reference https://fileformats.org/data/archive/rar/rar4/blocks/
import { crc32 } from 'node:zlib'
if (process.platform === 'win32' || existsSync('/usr/bin/bsdtar'))
  test('native RAR4 reader returns exactly the synthetic CAD member', () => {
    const header = (type: number, size: number, flags = 0) => {
      const x = Buffer.alloc(size)
      x[2] = type
      x.writeUInt16LE(flags, 3)
      x.writeUInt16LE(size, 5)
      return x
    }
    const sum = (block: Buffer) => {
      block.writeUInt16LE(crc32(block.subarray(2)) & 65535, 0)
      return block
    }
    const name = Buffer.from('example.cad')
    const h = header(0x74, 32 + name.length, 0x8000)
    h.writeUInt32LE(raw.length, 7)
    h.writeUInt32LE(raw.length, 11)
    h[15] = 2
    h.writeUInt32LE(crc32(raw), 16)
    h.writeUInt32LE(0x50a44000, 20)
    h[24] = 20
    h[25] = 0x30
    h.writeUInt16LE(name.length, 26)
    h.writeUInt32LE(32, 28)
    name.copy(h, 32)
    const archive = Buffer.concat([
      Buffer.from('526172211a0700', 'hex'),
      sum(header(0x73, 13)),
      sum(h),
      raw,
      sum(header(0x7b, 7)),
    ])
    assert.equal(packFormat(archive), 'RAR')
    const item = extractBoardPack(archive, {})
    assert.ok(item != null)
    assert.equal(item.container.type, 'RAR')
    assert.equal(item.container.member, 'example.cad')
    assert.equal(sha(item.body), sha(raw))
    assert.equal(readBoard(item.body).counts.pads, 2)
  })
