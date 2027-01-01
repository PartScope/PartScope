import test from 'node:test'
import assert from 'node:assert/strict'
import { chooseLanguage, getLocale, setModelText } from '@partscope/i18n'
import { storageText } from '../src/features/builder/storage-text.ts'

test('model and socket names remain intact inside combined storage labels', (t) => {
  const before = getLocale()
  t.after(() => {
    setModelText(new Map())
    chooseLanguage(before)
  })
  const name = '扩展卡示例 · 甲'
  const label = 'M.2_2 · 内侧下排'
  const drive = '样品盘 · 标准版'
  const fit = {
    expansion: { cards: [{ row: { name } }] },
    storage: {
      positions: [{ card: 'c1', label }],
      units: [{ row: { name: drive }, m2: { slot: { card: 'c1' } } }],
    },
  }
  setModelText(
    new Map([
      [name, 'Card · A'],
      [label, 'M.2_2 · Inner lower'],
      [drive, 'Drive · Standard'],
    ]),
  )
  const title = name + ' · PCIEX4 · ' + label
  chooseLanguage('en')
  const format = storageText(fit)
  assert.equal(format(title), 'Card · A · PCIEX4 · M.2_2 · Inner lower')
  assert.equal(
    format(drive + ' · 已分配扩展卡上的盘位，需核对卡端固件和上行链路。'),
    'Drive · Standard · Drive assigned to expansion card. Check card firmware and uplink.',
  )
  chooseLanguage('zh-CN')
  assert.equal(storageText(fit)(title), title)
  assert.ok(fit.storage.positions[0] != null)
  assert.equal(fit.storage.positions[0].label, label)
})
