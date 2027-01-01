// SPDX-License-Identifier: AGPL-3.0-only
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { gunzipSync } from 'node:zlib'
import { chooseLanguage, getLocale } from '@partscope/i18n'
import type { Bank, LabScene } from '../apps/web/src/features/cable-lab/types.ts'
import { fanPlan, gates, pinView, wireList } from '../apps/web/src/features/cable-lab/widgets.ts'
import { config, groupName, keyOf, topology } from '../apps/web/src/features/cable-lab/wiring.ts'
import { integrate } from '../apps/web/src/features/cable-lab/arrange.ts'
import { modelText } from '../apps/web/src/features/cable-lab/translation.ts'

const { audit } = await import('../packages/fit/src/loom/relax.ts')

const root = new URL('../apps/web/src/features/cable-lab/', import.meta.url)
type Frame = { id: string; bytes: number; hash: string; length: number; links: number; compare?: boolean }
const frames: Frame[] = JSON.parse(readFileSync(new URL('frames.json', root), 'utf8'))
test('Cable lab publishes only the five checked, data-only scenes with their depth images', () => {
  assert.deepEqual(frames.map((f) => f.id).sort(), ['a6', 'mf', 'mx', 'nx', 'u36'])
  for (const frame of frames) {
    const name = frame.id
    const bytes = readFileSync(new URL('media/' + name + '.gz', root))
    assert.equal(bytes.length, frame.bytes)
    assert.equal(createHash('sha256').update(bytes).digest('hex'), frame.hash)
    const text = gunzipSync(bytes, { maxOutputLength: 16 * 1024 * 1024 }).toString('utf8')
    assert.equal(text.length, frame.length)
    assert.equal(/(?:file:\/\/|\b[a-z]:[\\/]|localhost|127\.0\.0\.1|password|privateKey)/i.test(text), false)
    const { base }: { base: Parameters<typeof audit>[0] & { name: string } } = JSON.parse(text)
    assert.equal(base.name, name)
    assert.equal(base.sol.length, frame.links)
    for (const row of base.sol) {
      assert.ok(row.report.ok && row.tracks.length)
      for (const track of row.tracks) assert.ok(track.p.length >= 2)
    }
    for (const side of ['f', 'r'])
      for (const suffix of ['.webp', '-z.png', ...(frame.compare ? ['-old.webp'] : [])]) {
        assert.ok(readFileSync(new URL('media/' + name + '-' + side + suffix, root)).length > 0)
      }
    const check = audit(base, undefined)
    assert.equal(check.intr + check.inter + check.hard, 0, name)
    assert.ok(check.bends && check.safe, name)
  }
})

test('Cable panels translate archived labels without changing wire, socket or opening IDs', (t) => {
  const original = getLocale()
  t.after(() => chooseLanguage(original))
  for (const { id } of frames) {
    const bytes = readFileSync(new URL('media/' + id + '.gz', root))
    const { base, bank }: { base: LabScene; bank?: Bank } = JSON.parse(
      gunzipSync(bytes, { maxOutputLength: 16 * 1024 * 1024 }).toString('utf8'),
    )
    const prefs = config()
    const render = (locale: 'en' | 'zh-CN') => {
      chooseLanguage(locale)
      assert.equal(groupName('A'), '分线器 A')
      assert.equal(groupName('hub'), '机箱 Hub')
      const live = structuredClone(base)
      if (bank && Object.keys(prefs.targets).length) {
        const plan = topology(live, bank, prefs)
        integrate(live, plan, 1)
        assert.deepEqual(plan.errors, [])
      }
      const ctx = { base, live, bank, prefs, focus: '', sel: '' }
      const html = fanPlan(ctx) + wireList(ctx) + pinView(ctx)
      // Values and data attributes are raw model IDs, even when the visible text is English.
      const display = html.replace(/ (?:data-[\w-]+|value)="[^"]*"/g, '')
      assert.doesNotMatch(display, /cable\.\w+|\{\d+\}/)
      if (locale === 'en') {
        assert.match(display, /Pick a cable and opening/)
        assert.doesNotMatch(display, /\p{Script=Han}/u, id)
        for (const wire of live.sol) assert.doesNotMatch(modelText(wire.line.id), /\p{Script=Han}/u)
      } else {
        assert.match(display, /选一条线，指定穿线孔/)
        assert.match(display, /已连接 \d+ 条/)
        assert.match(display, bank ? /机箱风扇/ : /G360 原装三联扇/)
      }
      return {
        wires: live.sol.map((wire) => [keyOf(wire), wire.line.id, wire.line.header]),
        openings: gates(ctx).groups.map((gate) => gate.id),
      }
    }
    const compare = () => {
      const english = render('en')
      assert.deepEqual(render('zh-CN'), english)
      assert.deepEqual(render('en'), english)
    }
    compare()
    if (bank) {
      prefs.targets = { 'rear-140-1': 'direct', 'shroud-120-2': 'A', 'shroud-120-3': 'A' }
      compare()
    }
  }
})
