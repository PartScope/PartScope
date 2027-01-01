import assert from 'node:assert/strict'
import type { Library } from '../engine/library.ts'
import type { JobContext, Order } from '../engine/crew/types.ts'
import { fourTable, taskFor, phases, fourRoles } from '../engine/crew/plan.ts'
import { toolbox } from '../engine/crew/host.ts'
import { z } from 'zod'
import { required } from './assertions.ts'

export function sampleOrder(id: string, changes: Partial<Order> = {}): Order {
  const at = '2026-01-01T00:00:00.000Z'
  return {
    id,
    key: 'fixture-1',
    workflow: 4,
    at,
    created: at,
    name: id,
    last: '',
    model: 'fixture',
    query: id,
    state: 'queued',
    tasks: fourTable(),
    rev: 0,
    feedback: [],
    round: 0,
    usage: { total: 0, cached: 0, output: 0 },
    source: 'fixture',
    workers: 0,
    review: null,
    ...changes,
  }
}

// Historical records can still be inspected before the four-step scheduler
// imports them. Construct their actual roles without changing today's table.
export function legacyTasks() {
  return Object.fromEntries(
    Object.getOwnPropertyNames(phases)
      .filter((role) => !fourRoles.includes(role))
      .map((role) => [role, taskFor(role)]),
  )
}

export function sampleJob(
  lib: Library,
  id: string,
  role: string,
  changes: Partial<JobContext> = {},
): JobContext {
  const signal = changes.signal ?? new AbortController().signal
  const event = changes.event ?? (() => {})
  return {
    lib,
    id,
    role,
    order: sampleOrder(id),
    session: 'fixture',
    signal,
    event,
    valid() {
      signal.throwIfAborted()
    },
    serialize: async (fn) => fn(),
    conversation: false,
    feedback: [],
    handoffs: [],
    attach: () => assert.fail('Unexpected attachment'),
    startImages: new Set(),
    sawPhotos: new Set(),
    examined: new Set(),
    read: () => lib.read(id),
    change: () => assert.fail('Unexpected project edit'),
    ...toolbox({ signal, event, role }),
    ...changes,
  }
}

// Use real registrations. Inputs intentionally include malformed payloads in the
// rejection tests. Validate successful replies before exposing them to tests.
export class FixtureTools {
  readonly handlers = new Map<string, (payload: unknown) => unknown>()
  readonly tool: JobContext['tool'] = (name, description, schema, invoke) => {
    assert.ok(description)
    assert.ok(!this.handlers.has(name), 'Duplicate tool ' + name)
    this.handlers.set(name, (payload) => invoke(schema.parse(payload ?? {})))
  }
  readonly strict: JobContext['tool'] = (name, description, schema, invoke) => {
    const json = z.toJSONSchema(schema, { io: 'input' })
    assert.equal(json.type, 'object')
    assert.equal(json.additionalProperties, false)
    this.tool(name, description, schema, invoke)
  }
  invoke(name: string, payload?: unknown): unknown {
    return required(this.handlers.get(name), 'Tool unavailable ' + name)(payload)
  }
  method<Schema extends z.ZodType>(name: string, schema: Schema) {
    return (payload?: unknown) =>
      Promise.resolve(this.invoke(name, payload)).then((value) => schema.parse(value))
  }
}
