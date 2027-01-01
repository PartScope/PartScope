import { mkdtemp, rm, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { gzipSync } from 'node:zlib'
import { Delivery } from '@partscope/publisher'
import { ModelStore } from '@partscope/store'

export async function sandbox() {
  const root = await mkdtemp(join(tmpdir(), 'ps-test-'))
  const store = new ModelStore(join(root, 'registry'))
  return {
    root,
    store,
    close: async () => {
      store.close()
      await rm(root, { recursive: true, force: true })
    },
  }
}
export function triangle(extra: Record<string, unknown> = {}) {
  const buffer = Buffer.from(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]).buffer)
  const json = JSON.stringify({
    asset: { version: '2.0' },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0, name: 'sample' }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
    accessors: [
      { bufferView: 0, componentType: 5126, count: 3, type: 'VEC3', min: [0, 0, 0], max: [1, 1, 0] },
    ],
    bufferViews: [{ buffer: 0, byteLength: 36 }],
    buffers: [{ byteLength: buffer.length }],
    ...extra,
  })
  const text = Buffer.from(json.padEnd(Math.ceil(json.length / 4) * 4))
  const header = (...data: number[]) => Buffer.from(new Uint32Array(data).buffer)
  return Buffer.concat([
    header(0x46546c67, 2, text.length + 28 + buffer.length, text.length, 0x4e4f534a),
    text,
    header(buffer.length, 0x004e4942),
    buffer,
  ])
}
type Options = {
  id?: string
  version?: string
  scope?: 'local' | 'public'
  privateMedia?: boolean
  uri?: string
  badGzip?: boolean
  recipe?: boolean
}
export async function sample(
  root: string,
  {
    id = 'specimen',
    version = '1.0.0',
    scope = 'public',
    privateMedia = false,
    uri,
    badGzip = false,
    recipe = false,
  }: Options = {},
) {
  const folder = await mkdtemp(join(root, 'source-'))
  const out = new Delivery(folder)
  const name = 'Fixture ' + version
  const geometry = recipe ? 'geometry/recipe.json' : 'geometry/model.glb'
  const fit = 'geometry/fit.glb.gz'
  const cover = 'preview.png'
  if (recipe)
    await out.json(geometry, {
      engine: 'partscope/recipe@1',
      id,
      category: 'cpu',
      stock: {},
      textures: {},
      inputs: { viewerUrl: 'test' },
    })
  else await out.add(geometry, triangle(uri ? { images: [{ uri }] } : {}))
  await out.add(
    cover,
    Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl2A3AAAAAASUVORK5CYII=',
      'base64',
    ),
  )
  await out.add(fit, gzipSync(badGzip ? Buffer.from('broken') : triangle()))
  if (privateMedia) {
    const asset = await out.add('private/note.txt', 'This text must stay local.')
    await out.json('private/studio.json', { ink: { source: asset } })
  }
  await out.finish({
    version,
    scope,
    rig: { name, info: { socket: 'AM5', power: 120, graphics: true } },
    sources: { links: ['https://example.org/doc'] },
    adapter: recipe ? 'recipe' : 'glb',
    order: 1,
    cover,
    geometry,
    fit,
    product: {
      id,
      type: 1,
      name,
      brand: 'Local',
      tags: ['AM5'],
      parts: [['heat', 'Heat spreader', 'Demonstration']],
      specs: [['Details', [['Interface', 'AM5']]]],
      data: {
        id,
        dimensions: { width: 1000, height: 1000, depth: 1 },
        components: [{ id: 'sample', center: [500, 500, 0], size: [1000, 1000, 1] }],
      },
      note: 'pkg:/sources.json',
    },
  })
  return folder
}
export const read = async (folder: string, file = 'manifest.json') =>
  JSON.parse(await readFile(join(folder, file), 'utf8'))
export async function bytes(source: NodeJS.ReadableStream) {
  const blocks: Buffer<ArrayBuffer>[] = []
  for await (const block of source) blocks.push(Buffer.from(block))
  return Buffer.concat(blocks)
}
