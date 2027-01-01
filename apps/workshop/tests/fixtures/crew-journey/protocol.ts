import assert from 'node:assert/strict'
import { z } from 'zod'
import { required } from '../../assertions.ts'
import { responses } from '../../evidence-fixtures.ts'
import type { JobContext } from '../../../engine/crew/types.ts'
import type { Article } from './reference.ts'

type Request = { role: string; tool: string }
export interface Journal {
  sessions: string[]
  calls: Request[]
  images: string[]
  errors: { role: string; message: string; stack?: string }[]
  conflicts: Request[]
  peak: number
}
export const journal = (): Journal => ({
  sessions: [],
  calls: [],
  images: [],
  errors: [],
  conflicts: [],
  peak: 0,
})
export const summary = (value: unknown) => JSON.stringify(value).slice(0, 700)
const str = z.string()
export const overview = z.object({
  identity: z.object({ sku: str }),
  board: z.object({ mode: str }),
  items: z.array(
    z.object({ id: str, format: str, role: str, view: str.optional(), quarantine: z.unknown().optional() }),
  ),
})
export const pictures = (r: z.output<typeof overview>) => {
  const byView: Record<string, string> = {}
  for (const item of r.items) if (item.format === 'image' && item.view) byView[item.view] = item.id
  return z
    .record(str, str)
    .and(z.object({ front: str, bare: str, back: str }))
    .parse(byView)
}
export type Call = <S extends z.ZodType>(
  name: string,
  schema: S,
  args?: Record<string, unknown>,
  image?: boolean,
) => Promise<z.output<S>>
export function client(
  ctx: Pick<JobContext, 'catalog' | 'role' | 'signal'>,
  log: Journal,
  product: Article,
): Call {
  const { catalog, role, signal } = ctx
  const declared = new Map(catalog.declarations.map((d) => [d.name, d] as const))
  assert.equal(declared.size, catalog.declarations.length)
  assert.ok(![...declared.keys()].some((k) => /sign|approve|publish/.test(k)))
  async function send(
    tool: string,
    args: Record<string, unknown>,
    image: boolean,
    attempt = 0,
  ): Promise<unknown> {
    signal.throwIfAborted()
    assert.ok(declared.has(tool), 'Tool missing ' + role + ' / ' + tool)
    const n = log.calls.push({ role, tool })
    const response = await catalog.reply({ tool, arguments: args, callId: 'fixture-' + role + '-' + n })
    const body = required(response.contentItems[0])
    assert.equal(body.type, 'inputText')
    const json: unknown = JSON.parse(required(body.text))
    const header = z.object({ code: str.optional(), truncated: z.boolean().optional() }).parse(json)
    if (!response.success && header.code === 'STALE' && tool.startsWith('evidence_') && attempt < 6) {
      log.conflicts.push({ role, tool })
      const fresh = overview.parse(await send('ref_overview', {}, false))
      assert.equal(fresh.identity.sku, product.sku)
      if (tool === 'evidence_board_absent') assert.notEqual(fresh.board.mode, 'bound')
      if (args.source) {
        const current = fresh.items.find((q) => q.id === args.source)
        assert.ok(current && !current.quarantine)
        if (args.quote) {
          const page = await send('ref_text', { source: args.source, page: 1 }, false)
          assert.ok(JSON.stringify(page).includes(str.parse(args.quote)))
        }
      }
      if (args.candidate) {
        const row = required(
          responses.ref_facts.parse(await send('ref_facts', { candidate: args.candidate }, false)).items[0],
        )
        assert.equal(row.quote, args.quote)
        assert.equal(row.value, args.value)
        assert.equal(row.status, 'candidate')
      }
      return send(tool, args, image, attempt + 1)
    }
    assert.equal(response.success, true, role + ' / ' + tool + ' ' + summary(json))
    assert.ok(!header.truncated, 'Truncated result ' + tool)
    if (image) {
      const item = required(response.contentItems[1])
      assert.equal(item.type, 'inputImage', tool)
      assert.ok('imageUrl' in item)
      assert.match(required(item.imageUrl), /^data:image\/(png|jpeg|webp);base64,/)
      assert.ok(required(item.imageUrl).length > 550, tool)
      log.images.push(tool)
    }
    return json
  }
  return async <S extends z.ZodType>(
    name: string,
    schema: S,
    args: Record<string, unknown> = {},
    image = false,
  ) => schema.parse(await send(name, args, image))
}
