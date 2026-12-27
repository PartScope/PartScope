// Reconstruct the V8's original 24 rigid trials, never the active fans' versions.
// node tools/migrate/fan-trials.mjs [--root <library>] [--version 1.0.2] [--out <report.json>]
// The helper for resurvey-coolers returns only coolerSurvey.rotorTrials.
// No packages, catalogs or SQLite records are written by this command.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFile, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { pathToFileURL } from 'node:url'
import { versionSchema } from '@partscope/contract'
import { inspect, libraryRoot, projectRoot } from '@partscope/store'
import { rotorTrialPose, rotorTrialSeat } from '@partscope/fit/cooling-fans'
import { bindOptions } from '../../apps/workshop/tools/ps/options.mjs'

const digest = (b) => createHash('sha256').update(b).digest('hex')
const id = 'v8-ace-3dhp'
const station = join(projectRoot, 'apps/workshop/products/30-cm-v8-ace-3dhp')
const badgeSha = '8de68e941ff4f19d4a71bdeb787133cd678182e3d92aaa5301373359625b084e'
const badgeReportSha = '54163c6679217e13a50d5a8516ee275d1ea531eed964dbb1c8171b9064b7ced4'
const originalSha = '77fd88a0ac138853322e66dd89467892a6e6d537afc3ffd81ef94346b4efe7d8'
// Hash canonical JSON so checkout line endings cannot alter the evidence.
const reportSha = '046cf9025a83e1fefc490ecf7d6096a6c2dbf8b5b07562eb48fb7c0aae5bae4b'
const measured = [
  {
    id: 'masterfan-a120-gold',
    version: '1.0.1',
    geometrySha256: '74722432486cc8b9e1cbeffcb051ab15585f733991136c5b2a4b413191bd50d3',
    poseSha256: '6c89a8cd152907a67a54ffda95b7d80df6f9f4bb3d4f9de7549d9f0c1838640c',
  },
  {
    id: 'nf-a12x25-g2-pwm',
    version: '1.0.0',
    geometrySha256: '162479637a8445436565870d9472bf8b6a6db077fac3d441bf2bb549f09f7ead',
    poseSha256: '2ae4b1ec794b4096274d68c2de0aa0bb61707724cb93bf1764b3b5ed80c55ff4',
  },
]
const read = async (name) => JSON.parse(await readFile(join(station, name), 'utf8'))

async function originalFan(root, { id, version, geometrySha256, poseSha256 }) {
  const { product, manifest } = await inspect(join(root, 'public', 'fan', id, version))
  assert.equal(manifest.scope, 'public')
  assert.equal(manifest.category, 'fan')
  assert.equal(manifest.id, id)
  assert.equal(manifest.version, version)
  assert.equal(product._bundle.geometrySha256, geometrySha256, 'Measured full model changed: ' + id)
  const info = product.rig.info
  const pose = rotorTrialPose(info)
  assert.equal(digest(pose), poseSha256, 'Measured mounting frame changed: ' + id)
  return { info, proof: { id, version, geometrySha256, pose } }
}

export async function rotorTrials(root, cooler, bytes) {
  if (cooler.id !== id) return
  const hostSha = digest(bytes)
  const badge = hostSha === badgeSha
  assert.ok(badge || hostSha === originalSha, 'Cooler geometry changed; repeat the rigid trials')
  if (cooler._bundle?.geometrySha256) assert.equal(cooler._bundle.geometrySha256, hostSha)
  const report = await read('proof/swap.json')
  assert.equal(digest(JSON.stringify(report)), reportSha, 'Trial report has changed')
  if (badge) {
    // The active fans have new lead metadata. Require the exact same geometry
    // and mount pose before comparing the re-run with the original fixture.
    const repeat = await read('proof/swap-badge.json')
    assert.equal(digest(JSON.stringify(repeat)), badgeReportSha)
    for (const [i, sample] of measured.entries()) {
      const version = ['1.0.2', '1.0.1'][i]
      await originalFan(root, { ...sample, version })
      for (const row of repeat.trials.filter((t) => t.fan === sample.id)) {
        assert.equal(row.version, version)
        row.version = sample.version
      }
    }
    assert.deepEqual(repeat, report, 'A fan trial result changed after the badge repair')
  }
  const source = bindOptions(station, await read('rig.json'), bytes).info
  const info = cooler.rig.info
  const pose = rotorTrialPose(info)
  assert.equal(pose, rotorTrialPose(source), 'Installed cooler frame differs from the trial fixture')
  assert.equal(digest(pose), 'a2b0ffe4b86b4cef11775b9bc17fc44cede11791b0f3ce9a0b3f312dc44a8f23')
  const originals = await Promise.all(measured.map((f) => originalFan(root, f)))
  const sites = []
  let count = 0
  assert.equal(info.fanSites.length, source.fanSites.length)
  for (const seat of source.fanSites) {
    const installed = info.fanSites.find((s) => s.id === seat.id)
    assert.ok(installed)
    assert.equal(rotorTrialSeat(installed), rotorTrialSeat(seat), 'Changed trial seat: ' + seat.id)
    assert.deepEqual(seat.flow, [-1, 0, 0])
    assert.deepEqual(seat.up, [0, 0, 1])
    for (const sample of seat.samples) {
      const fan = originals.find(({ proof: f }) => f.id === sample.id && f.version === sample.version)
      assert.ok(fan, 'Unexpected fan in the trial set')
      const f = fan.info
      assert.deepEqual(f.inlet, [0, 0, 1])
      assert.equal(f.pitch, seat.pitch)
      const rows = report.trials.filter(
        (t) =>
          t.fan === sample.id &&
          t.version === sample.version &&
          t.site === seat.id &&
          t.thick === sample.depth,
      )
      assert.deepEqual(
        rows.map((r) => r.quarter),
        [0, 1, 2, 3],
      )
      for (const r of rows) {
        assert.equal(r.targetPitch, f.pitch)
        assert.deepEqual(r.holeError, [0, 0, 0, 0])
        // Missing guard is not equivalent to stripping the G2's corner pads.
        const guard = r.keepGuard ? f.guard.depth : 0
        assert.equal(r.thick, f.guard && !r.keepGuard ? f.nominal : f.thickness)
        const side = seat.into[0]
        const origin = seat.at[0] + (side * (r.thick - guard)) / 2 - (side < 0 ? guard : 0)
        assert.ok(Math.abs(origin - r.atX) < 0.0001, 'Measured placement differs from the frame')
        count++
      }
    }
    sites.push({ id: seat.id, pose: rotorTrialSeat(seat) })
  }
  assert.equal(count, report.trials.length)
  assert.equal(count, 24)
  return {
    version: 1,
    reportSha256: badge ? badgeReportSha : reportSha,
    trials: count,
    host: { id, geometrySha256: hostSha, pose },
    fans: originals.map((f) => f.proof),
    sites,
  }
}

async function main() {
  const { values } = parseArgs({
    options: {
      root: { type: 'string' },
      version: { type: 'string', default: '1.0.2' },
      out: { type: 'string' },
    },
  })
  const root = resolve(values.root || libraryRoot())
  const dir = join(root, 'public', 'cooler', id, versionSchema.parse(values.version))
  const { product, manifest } = await inspect(dir)
  assert.equal(product.id, id)
  assert.equal(manifest.category, 'cooler')
  const proof = await rotorTrials(root, product, await readFile(join(dir, manifest.entries.geometry)))
  const json = JSON.stringify(proof, null, 2) + '\n'
  if (values.out) await writeFile(resolve(values.out), json, { flag: 'wx' })
  console.log(
    JSON.stringify({
      cooler: id,
      version: manifest.version,
      trials: proof.trials,
      fans: proof.fans.map((f) => f.id + '@' + f.version),
      sites: product.rig.info.fanSites.map((s) => ({ id: s.id, samples: s.samples })),
      bytes: Buffer.byteLength(json),
      sha256: digest(json),
      out: values.out,
    }),
  )
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) await main()
