// MCP stdio adapter. One line of JSON-RPC per request, diagnostics never go to stdout.
import { z } from 'zod'
import type { StockScope } from './tools.ts'
import type { Library } from '../library.ts'
import { createInterface } from 'node:readline'
import { toolsFor } from './tools.ts'
import { need, explain } from '../util.ts'
export async function serveTools(
  lib: Library,
  scope: StockScope = {},
  input: NodeJS.ReadableStream = process.stdin,
  output: NodeJS.WritableStream = process.stdout,
) {
  const controller = new AbortController(),
    host = toolsFor(lib, { ...scope, signal: controller.signal })
  const send = (msg: object) => output.write(JSON.stringify({ jsonrpc: '2.0', ...msg }) + '\n')
  const lines = createInterface({ input, crlfDelay: Infinity })
  let ready = false
  try {
    for await (const raw of lines) {
      if (!raw.trim()) continue
      let value: unknown
      try {
        if (raw.length > 1024 * 1024) throw Error()
        value = JSON.parse(raw)
      } catch {
        send({ id: null, error: { code: -32700, message: 'Expected a single JSON-RPC request' } })
        continue
      }
      const m = z
        .object({
          id: z.union([z.string(), z.number()]).nullish(),
          jsonrpc: z.literal('2.0'),
          method: z.string(),
          params: z
            .looseObject({
              protocolVersion: z.string().optional(),
              name: z.string().optional(),
              arguments: z.unknown().optional(),
            })
            .nullish(),
        })
        .safeParse(value).data
      if (!m) {
        send({
          id: value && typeof value === 'object' && 'id' in value ? value.id : null,
          error: { code: -32600, message: 'Invalid request' },
        })
        continue
      }
      if (m.id == null) continue
      const id = m.id,
        reply = (result: unknown) => send({ id, result })
      try {
        if (m.method === 'initialize') {
          const v = m.params?.protocolVersion ?? ''
          const protocolVersion = ['2024-11-05', '2025-03-26', '2025-06-18', '2025-11-25'].includes(v)
            ? v
            : '2025-06-18'
          ready = true
          reply({
            protocolVersion,
            capabilities: { tools: { listChanged: false } },
            serverInfo: { name: 'partscope-models', version: '1.1.0' },
            instructions:
              'Model library operations. Search before generating. model_preview accepts a stock key or a staged ticket and returns a real image. A ticket is scoped to the current task. Distances in millimetres.',
          })
        } else if (m.method === 'ping') reply({})
        else if (!ready) send({ id, error: { code: -32002, message: 'Initialize first' } })
        else if (m.method === 'tools/list')
          reply({ tools: host.declarations.map(({ type: _type, ...r }) => r) })
        else if (m.method === 'tools/call') {
          need(typeof m.params?.name === 'string', '缺少工具名')
          const { ok, data, png } = await host.invoke(m.params.name, m.params.arguments || {}, String(id))
          const content: { type: string; text?: string; data?: string; mimeType?: string }[] = [
            { type: 'text', text: JSON.stringify(data) },
          ]
          if (png) content.push({ type: 'image', mimeType: 'image/png', data: png.toString('base64') })
          reply({ content, isError: !ok })
        } else send({ id, error: { code: -32601, message: 'Method not found' } })
      } catch (e) {
        send({ id, error: { code: -32602, message: explain(e).message } })
      }
    }
  } finally {
    controller.abort()
    lines.close()
    await host.drain()
  }
}
