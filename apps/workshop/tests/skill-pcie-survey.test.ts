import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { boardSlotFindings } from '../tools/ps/board-slots.ts'

test('a slot survey requires an insertion datum, real owners and separate cover and obstruction lists', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'slot-survey-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const inspect = (info: unknown) => {
    writeFileSync(join(dir, 'rig.json'), JSON.stringify({ info }))
    return boardSlotFindings(dir, {}, new Set(['PEG', 'trim', 'socket']))
  }
  const slot = {
    id: 'PEG',
    mechanical: 4,
    lanes: 4,
    open: true,
    maxEdge: 8,
    maxLength: 52,
    removableParts: ['trim'],
    fixedBlockers: ['socket'],
    survey: 'Board photo and exported cross-section',
  }
  const verify = (delta = {}, at = [0, 1, 2]) =>
    inspect({ expansionSlots: [{ ...slot, ...delta }], rules: { frame: { seats: { PEG: { at } } } } })
  assert.deepEqual(verify(), [])
  for (const delta of [
    { open: false },
    { survey: '' },
    { mechanical: 1 },
    { maxLength: 50 },
    { fixedBlockers: ['trim'] },
    { fixedBlockers: ['missing'] },
    { removableParts: undefined },
    { coverParts: ['socket'] },
  ])
    assert.ok(verify(delta).length)
  assert.ok(verify({}, []).length)
  assert.ok(inspect({}).length)
  assert.deepEqual(inspect({ noExpansionSlots: true, slotEvidence: 'no sockets on either side' }), [])
})
