import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'
import { strict as assert } from 'node:assert'
import { readFileSync, readdirSync } from 'node:fs'
import test from 'node:test'
import { $t, msgText, chooseLanguage, chooseLocale, english, getLocale, setModelText } from '@partscope/i18n'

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

const directory = new URL('../packages/i18n/', import.meta.url)
function messages(file: string, language: 'en' | 'zh-CN') {
  const parsed: unknown = JSON.parse(readFileSync(new URL(language + '/' + file, directory), 'utf8'))
  assert.ok(parsed && typeof parsed === 'object' && !Array.isArray(parsed))
  const result = new Map<string, string>()
  const entries: [string, unknown][] = Object.entries(parsed)
  for (const [id, text] of entries) {
    assert.ok(typeof text === 'string' && text.trim(), file + ' / ' + id)
    result.set(id, text)
  }
  return result
}
const slots = (text: string) => new Set([...text.matchAll(/\{(\d+)\}/g)].map((m) => Number(m[1])))

const files = (language: string) =>
  readdirSync(new URL(language + '/', directory))
    .filter((f) => f.endsWith('.json'))
    .sort()

test('English and Chinese catalogs have the same stable IDs and numbered slots', () => {
  const params = new Map<string, number>()
  assert.deepEqual(files('en'), files('zh-CN'))
  for (const file of files('en')) {
    const en = messages(file, 'en')
    const zh = messages(file, 'zh-CN')
    assert.deepEqual(new Set(en.keys()), new Set(zh.keys()))
    for (const [id, text] of en) {
      assert.match(id, /^[a-z]+\.[a-zA-Z0-9]+$/)
      assert.ok(id.startsWith(file.slice(0, -4)) && !params.has(id), id)
      assert.doesNotMatch(text, /[\u3400-\u9fff\u202a-\u202e\u2066-\u2069]|\{\}/, id)
      const expected = slots(text)
      assert.deepEqual(slots(zh.get(id)!), expected, id)
      assert.deepEqual(expected, new Set(Array.from({ length: expected.size }, (_, i) => i)), id)
      params.set(id, expected.size)
    }
  }
})

test('message IDs preserve parameters, plural forms, and the selected language', (t) => {
  const before = getLocale()
  t.after(() => chooseLanguage(before))
  chooseLanguage('en')
  assert.equal(msgText('shell.hardwareAtlas'), 'Hardware atlas')
  assert.equal(msgText('phrases.fillEmptyBays', 1), 'Fill 1 empty bay')
  assert.equal(msgText('phrases.fillEmptyBays', 3), 'Fill 3 empty bays')
  assert.equal(msgText('phrases.viewIntersectionsParts', 1), 'View intersections · 1 part')
  assert.equal(msgText('phrases.fillEmptyBays', '$&{0}'), 'Fill $&{0} empty bays')
  chooseLanguage('zh-CN')
  assert.equal(msgText('shell.hardwareAtlas'), '硬件图鉴')
  assert.equal(msgText('phrases.fillEmptyBays', 3), '填满空位 · 3 个')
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

test('UI message calls have a known ID and supply every parameter', () => {
  const expected = new Map<string, number>()
  for (const file of files('en')) {
    for (const [id, text] of messages(file, 'en')) expected.set(id, slots(text).size)
  }
  const failures: string[] = []
  for (const dir of ['apps/web/src', 'apps/workshop/ui', 'apps/workshop/player']) {
    const root = fileURLToPath(new URL('../' + dir, import.meta.url))
    for (const name of readdirSync(root, { recursive: true, encoding: 'utf8' })) {
      if (!/\.[jt]sx?$/.test(name)) continue
      const file = join(root, name)
      const text = readFileSync(file, 'utf8')
      if (!text.includes('@partscope/i18n') && !name.endsWith('.tsx')) continue
      const ast = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true)
      function visit(n: ts.Node) {
        const issue = (reason: string) =>
          failures.push(
            name + ':' + (ast.getLineAndCharacterOfPosition(n.getStart()).line + 1) + ' ' + reason,
          )
        // Paths may refer to localized files. Visible JSX copy should always use an ID.
        if (
          (ts.isJsxText(n) ||
            (ts.isStringLiteralLike(n) &&
              (ts.isJsxExpression(n.parent) ||
                (ts.isJsxAttribute(n.parent) && n.parent.name.getText(ast) !== 'href')))) &&
          /[\u3400-\u9fff]/.test(n.text)
        )
          issue('Use a message ID for static JSX text')
        if (ts.isCallExpression(n) && ts.isIdentifier(n.expression)) {
          const first = n.arguments[0]
          if (n.expression.text === 'msgText') {
            if (!first || !ts.isStringLiteral(first)) issue('Expected a literal message ID')
            else if (expected.get(first.text) !== n.arguments.length - 1)
              issue(first.text + ' needs ' + expected.get(first.text) + ' parameters')
          }
          if (
            n.expression.text === '$t' &&
            first &&
            ts.isStringLiteralLike(first) &&
            /[\u3400-\u9fff]/.test(first.text)
          )
            issue('Use a message ID for static UI text')
        }
        ts.forEachChild(n, visit)
      }
      visit(ast)
    }
  }
  assert.deepEqual(failures, [])
})
