import assert from 'node:assert/strict'
import { z } from 'zod'
import type { StockReply, toolsFor } from '../engine/stock/tools.ts'

export function failureCode(reply: StockReply) {
  assert.equal(reply.ok, false)
  return reply.data.code
}

const canonical = z.looseObject({ validation: z.string() })
const version = z.looseObject({ key: z.string(), sha256: z.string() })
const profile = version.extend({ validation: z.string(), rays: z.number() })
const responses = {
  model_search: z.looseObject({ total: z.number(), results: z.array(z.unknown()) }),
  model_standard_generate: z.discriminatedUnion('existing', [
    profile.extend({ existing: z.literal(false), ticket: z.string() }),
    profile.extend({ existing: z.literal(true) }),
  ]),
  model_standard_catalog: z.looseObject({
    items: z.array(z.looseObject({ id: z.string(), keys: z.array(z.string()) })),
  }),
  model_standard_check: canonical,
  model_preview: z.looseObject({ sha256: z.string(), preview: z.string() }),
  model_udimm_check: z.looseObject({
    datum: z.looseObject({ measured: z.boolean() }),
    banks: z.array(z.number()),
    independent: z.string(),
  }),
  model_add: version,
}

export function stockRunner(tools: ReturnType<typeof toolsFor>) {
  type Reply<K extends keyof typeof responses> = z.output<(typeof responses)[K]>
  async function invoke<K extends keyof typeof responses>(
    name: K,
    input?: unknown,
  ): Promise<{ data: Reply<K>; png?: Buffer }>
  async function invoke(name: keyof typeof responses, input: unknown = {}) {
    const result = await tools.invoke(name, input)
    assert.equal(result.ok, true, name + ' ' + JSON.stringify(result.data))
    return { data: responses[name].parse(result.data), png: result.png }
  }
  async function run<K extends keyof typeof responses>(name: K, input?: unknown) {
    return (await invoke(name, input)).data
  }
  return { invoke, run }
}
