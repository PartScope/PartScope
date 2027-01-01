import { z } from 'zod'
import { snapshotLibrary, copyRevision, copyStock } from './snapshot-fixtures.ts'
import { required } from './assertions.ts'
// Optional integration diagnostic. A reviewed, canonical source tree and
// a fresh, disposable private library. The running cell contributes only
// four static JSON records. Do not copy any worker modules, its package
// manager files, network configuration, database or executable artifacts.
import fs from 'node:fs'
import { join, resolve, dirname, relative } from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { Library, objects } from '../engine/library.ts'
import { need } from '../engine/util.ts'
import { spec, packet } from '../engine/crew/cert/contract.ts'
import { inspectModel } from '../engine/glb.ts'
import { geometry, printing, lockedGeometry } from '../engine/crew/cert/mesh.ts'
import { inspectCell, importCell } from '../engine/crew/cert/index.ts'
import { checkFit } from '../engine/samples/clearance.ts'
import { diagnose } from '../engine/crew/cert/guide.ts'
import { resolveReceipt, records } from '../engine/crew/cert/evidence.ts'
import { probeScene, apertureTests, sweepFan } from '../engine/crew/cert/probes.ts'
const id = required(process.argv[2])
spec(id)
const here = fs.realpathSync(dirname(fileURLToPath(import.meta.url))),
  w = resolve(here, '../..')
const site = fs.mkdtempSync(join(here, 'crew-cert-scratch-'))
const cp = (p: string) => {
  const f = join(w, p),
    d = join(site, p)
  need(fs.realpathSync(f) === f, 'only canonical files')
  fs.mkdirSync(dirname(d), { recursive: true })
  fs.cpSync(f, d, { recursive: true, filter: (n) => !fs.lstatSync(n).isSymbolicLink() })
}
function privateLibrary() {
  const root = join(w, id, 'library')
  const source = snapshotLibrary(root)
  const lib = new Library(join(site, id, 'library'))
  try {
    const doc = copyRevision(source, lib, id)
    for (const h of objects(doc)) {
      const p = join(root, 'objects', h.slice(0, 2), h)
      need(fs.realpathSync(p) === p && lib.put(fs.readFileSync(p)) === h, 'object digest mismatch')
    }
    const k = 'production/gate/1/' + id
    lib.cache(k, required(source.cache(k)))
  } finally {
    source.close()
    lib.close()
  }
}
async function diagnostic() {
  const { ledger, bytes } = packet(site)
  const meta = await inspectModel(bytes)
  const host = snapshotLibrary(join(w, 'bench-private'))
  try {
    const doc = host.read(id).doc
    try {
      resolveReceipt(doc, ledger, records(host, doc), meta)
    } catch (e) {
      console.log(
        'survey gate',
        e instanceof Error ? e.message : String(e),
        e && typeof e === 'object' && 'issues' in e && Array.isArray(e.issues) ? e.issues.length : undefined,
      )
    }
    console.log('geometry', meta.size, meta.triangles)
    const { width, height, depth } = doc.identity
    const scene = geometry(bytes, ledger, [width, height, depth], [])
    if (process.argv.includes('--guide')) {
      const audit = await diagnose(site, { points: true })
      console.log(
        'measured details',
        audit.unresolved,
        'located',
        required(audit.pointCandidates).filter((q) => 'observedSurface' in q).length,
      )
      if ('blocked' in audit.sites) console.log('anchored stock', audit.sites.blocked)
      else
        console.log(
          'anchored stock',
          audit.sites.bindings,
          'unlinked',
          audit.sites.missing.length,
          audit.sites.missing.slice(0, 3).map((m) => [m.part, m.instance, m.stock]),
        )
    }
    const local = new Library(join(site, id, 'library'))
    try {
      // A second independent run, with the trusted public stock. Actual
      // revisions, assembly and cache remain inside this disposable library.
      const opt = 'optics-' + id,
        orig = local.read.bind(local),
        before = local.head(id)
      local.read = (k: string, r) => (k === opt ? host.read(k) : orig(k, r))
      const get = local.get.bind(local)
      local.get = (k) => (local.present(k) ? get(k) : host.get(k))
      copyStock(host, local)
      for (const k of ['crew/' + id + '/survey', 'crew/' + id + '/supplies', 'crew/verification/1/' + id])
        local.cache(k, host.cache(k))
      const proof = await lockedGeometry(local, ledger, scene)
      console.log('locked', proof.types, proof.contacts, proof.verifiedTriangles, proof.maximum)
      const ctx = {
        lib: local,
        id,
        role: 'model',
        valid() {},
        serialize: async <T>(f: () => T | Promise<T>) => f(),
      }
      const dry = await inspectCell(ctx, site)
      console.log('inspectCell', dry.ok, dry.issues.slice(0, 2))
      const result = await importCell(ctx, site)
      console.log('importCell', result.ok, result.issues.slice(0, 2))
      need(result.ok === dry.ok, 'same candidate gave different gate outcomes')
      need(required(local.head(id)).rev === required(before).rev + Number(result.ok), 'non-atomic import')
    } finally {
      local.close()
    }
    try {
      console.log('print', (await printing(host, doc, ledger, bytes, scene)).count)
    } catch (caughtReason) {
      const e = caughtReason instanceof Error ? caughtReason : new Error(String(caughtReason))
      console.log('blocked print', e.message)
    }
    const reader = probeScene(scene.model, ledger)
    try {
      console.log('interfaces', apertureTests(reader, ledger))
    } catch (caughtReason) {
      const e = caughtReason instanceof Error ? caughtReason : new Error(String(caughtReason))
      console.log('blocked apertures', e.message)
    }
    for (const r of ledger.rotors)
      try {
        console.log('sweep', sweepFan(reader, r))
      } catch (caughtReason) {
        const e = caughtReason instanceof Error ? caughtReason : new Error(String(caughtReason))
        console.log('blocked motion', e.message)
      }
    if (process.argv.includes('--fit')) {
      // No edits or exemptions. This diagnostic is useful even if the
      // source locations still block acceptance upstream.
      const parts = meta.meshNodes.map((p) => {
        const [x, y, z] = p.min.map((v, i) => (v + required(p.max[i])) / 2),
          [w, h, d] = p.min.map((v, i) => required(p.max[i]) - v)
        return {
          id: required(p.chain.at(-1)).name,
          x: required(x) + width / 2,
          y: height / 2 - required(y),
          z: required(z),
          w: required(w),
          h: required(h),
          d: required(d),
        }
      })
      const zones = ledger.zones.map((q) => ({ ...q, x: q.at[0], y: q.at[1], z: q.at[2] }))
      const fit = checkFit(
        { ...scene.model, bores: ledger.zones.filter((q) => q.kind === 'bore') },
        { parts, zones },
      )
      console.log(
        'fit',
        fit.intersections.length,
        fit.intersections.slice(0, 10),
        fit.passages.filter((r) => r.failed.length).map((r) => r.zone),
      )
    }
  } finally {
    host.close()
  }
}
try {
  for (const f of ['cell.json', 'cell-input.json', 'survey.json', 'supply.json']) {
    const p = join(w, 'crew-cells', id, f)
    need(fs.realpathSync(p) === p && fs.statSync(p).isFile(), 'cell file')
    const row: unknown = JSON.parse(fs.readFileSync(p, 'utf8'))
    fs.writeFileSync(join(site, f), JSON.stringify(row))
  }
  for (const dir of [
    'bench/engine',
    'bench/recipes',
    'bench/rules',
    'bench/lib',
    'bench/package.json',
    'bench/standard',
    'bench/definitions',
    'bench/pcb',
    'station/src',
    'station/package.json',
    'bench/parts',
    'bench/licenses',
    id + '/assemble.mjs',
    id + '/ownership.mjs',
    id + '/stock',
    ...(id === 'pro6000'
      ? [id + '/research/refs.json']
      : [id + '/logs/source-ids.json', id + '/logs/source-ids-hd.json', id + '/placements.json']),
  ])
    cp(dir)
  const book = z
    .object({ image: z.string() })
    .parse(JSON.parse(fs.readFileSync(join(site, 'station/src/parts/ink', id + '.json'), 'utf8')))
  cp('station/public/assets/' + id + '-ink-' + book.image.slice(0, 14) + '.webp')
  privateLibrary()
  const output = spawnSync(
    process.execPath,
    ['--max-old-space-size=9200', 'bench/engine/crew/cert/producer.ts', id],
    {
      cwd: site,
      encoding: 'utf8',
      env: { ...process.env, PARTSCOPE_LIBRARY: join(site, id, 'library') },
      timeout: 180000,
      windowsHide: true,
    },
  )
  console.log(output.stdout.slice(-700), output.stderr.slice(0, 1200))
  if (output.error) throw output.error
  if (output.status !== 0) process.exitCode = 1
  else await diagnostic()
} finally {
  const absolute = fs.realpathSync(site)
  need(
    absolute === site &&
      dirname(absolute) === here &&
      /^crew-cert-scratch-[A-Za-z0-9]+$/.test(relative(here, absolute)),
    'scratch directory changed',
  )
  fs.rmSync(absolute, { recursive: true, force: true, maxRetries: 3, retryDelay: 120 })
}
