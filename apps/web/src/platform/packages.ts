import {
  inventorySchema,
  mutationSchema,
  manifestSchema,
  type Inventory,
  type Command,
} from '@partscope/contract'
import { isRecord } from './products.ts'
import { request } from './http.ts'
export async function inventory(signal?: AbortSignal): Promise<Inventory> {
  return inventorySchema.parse(await request('./api/v1/packages', { signal }))
}
export async function metadata(id: string, version: string, signal?: AbortSignal) {
  return manifestSchema.parse(
    await request('./api/v1/packages/' + id + '/' + version + '/manifest', { signal }),
  )
}
async function mutate(url: string, body: BodyInit, type: string) {
  const session = await request('./api/v1/session')
  if (!isRecord(session) || typeof session.token !== 'string' || !session.token)
    throw Error('Invalid local session')
  return mutationSchema.parse(
    await request(url, {
      method: 'POST',
      headers: { 'x-partscope-session': session.token, 'content-type': type },
      body,
    }),
  )
}
export const act = (id: string, command: Command) =>
  mutate('./api/v1/packages/' + id + '/actions', JSON.stringify(command), 'application/json')
export const install = (file: File, revision: number, stage: boolean) =>
  mutate(
    './api/v1/packages?revision=' + revision + '&stage=' + (stage ? '1' : '0'),
    file,
    'application/octet-stream',
  )
