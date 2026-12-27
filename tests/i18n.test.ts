import { strict as assert } from 'node:assert'
import { readFileSync, readdirSync } from 'node:fs'
import test from 'node:test'
import { $t, chooseLanguage, chooseLocale, english, getLocale, setModelText } from '@partscope/i18n'

test('explicit locale, saved preference, browser and fallback are applied in order', () => {
  assert.equal(chooseLocale('en', 'zh-CN', 'zh-TW'), 'en')
  assert.equal(chooseLocale('invalid', 'en', 'zh-CN'), 'en')
  assert.equal(chooseLocale(null, null, 'zh-Hans-CN'), 'zh-CN')
  assert.equal(chooseLocale(null, null, 'de-CH'), 'en')
  assert.equal(chooseLocale('zh-CN', 'en', 'en-US'), 'zh-CN')
  assert.equal(chooseLocale('__proto__', 'it', 'zh'), 'zh-CN')
})

test('only translated display text changes when switching languages', (t) => {
  const original = getLocale()
  t.after(() => {
    setModelText(new Map())
    chooseLanguage(original)
  })
  const raw = { name: '主板', id: 'board-01' }
  chooseLanguage('en')
  assert.equal($t(raw), raw)
  assert.equal($t(0), 0)
  assert.equal($t(false), false)
  assert.equal($t('hardware/未知型号'), 'hardware/未知型号')
  assert.equal($t('PCIe 5.0 ×16 · 120 mm'), 'PCIe 5.0 ×16 · 120 mm')
  assert.equal($t('硬件图鉴'), 'Hardware atlas')
  assert.equal($t('卡高 133 mm，限高 151 mm'), 'Card height 133 mm, limit 151 mm')
  assert.equal($t('查看交线 · 1 个部件'), 'View intersections · 1 part')
  assert.equal($t('查看交线 · 2 个部件'), 'View intersections · 2 parts')
  assert.equal($t('填满空位 · 1 个'), 'Fill 1 empty bay')
  assert.equal($t('填满空位 · 7 个'), 'Fill 7 empty bays')
  assert.equal($t('安装时取下风扇'), 'Remove Fan for installation')
  setModelText(
    new Map([
      ['硬件图鉴', 'Bad override'],
      ['显卡插槽', 'Graphics slot'],
      ['基础标注', 'First label'],
    ]),
  )
  assert.equal($t('硬件图鉴'), 'Hardware atlas')
  assert.equal($t('显卡插槽'), 'Graphics slot')
  assert.equal($t('查看基础标注'), 'View First label')
  setModelText(new Map([['基础标注', 'Updated label']]))
  assert.equal($t('查看基础标注'), 'View Updated label')
  chooseLanguage('zh-CN')
  assert.equal($t('硬件图鉴'), '硬件图鉴')
  assert.equal(english('基础标注'), 'Updated label')
  assert.equal(raw.name, '主板')
})

test('every English UI message accounts for all placeholders', () => {
  const base = new URL('../packages/i18n/en/', import.meta.url)
  for (const file of readdirSync(base).filter((f) => f.endsWith('.json'))) {
    const entries: Record<string, string> = JSON.parse(readFileSync(new URL(file, base), 'utf8'))
    for (const [source, translated] of Object.entries(entries)) {
      assert.ok(source.trim() && translated.trim(), file + ' / ' + source)
      assert.doesNotMatch(translated, /[\u3400-\u9fff\u202a-\u202e\u2066-\u2069]/, file + ' / ' + source)
      const params = new Set([...translated.matchAll(/\{(\d+)\}/g)].map((m) => Number(m[1])))
      assert.deepEqual(
        params,
        new Set(Array.from({ length: source.split('{}').length - 1 }, (_, i) => i)),
        file + ' / ' + source,
      )
    }
  }
})

test('atlas labels preserve electrical terminology and the units of lane counts', () => {
  const architecture = english('交错式 PFC / 全桥 LLC / 同步整流 / 低压 DC-DC')
  assert.match(architecture, /Interleaved PFC/)
  assert.match(architecture, /Low-voltage DC-DC/)
  assert.doesNotMatch(architecture, /[\u3400-\u9fff]/)
  assert.equal(english('电磁干扰滤波'), 'EMI filter')
  const filter = english('同版评测列出 4 颗 X 电容、6 颗 Y 电容和两只电感。屏蔽盒内布置为示意。')
  assert.match(filter, /four X capacitors, six Y capacitors and two inductors/)
  assert.doesNotMatch(filter, /LED|[\u3400-\u9fff]/)
  const budget = english(
    '按 PCIE7 与 SLIM3–6 全部使用计算。当前扩展与存储合计 PCIe 4.0 ×68，另有 0 路 SATA。X550 的 PCIe 3.0 ×4 和 BMC 独立计算。',
  )
  assert.match(budget, /PCIe 4\.0 ×68 plus 0 SATA ports/)
  assert.doesNotMatch(budget, /[\u3400-\u9fff]/)
})
