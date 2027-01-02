// SPDX-License-Identifier: AGPL-3.0-only
import { isKind, isRecord, isSlug, normalized, photoLimit, type Intake } from './contract.ts'

export class Refusal extends Error {
  status: number
  constructor(status: number, code: string) {
    super(code)
    this.status = status
  }
}
export function requireInput(ok: unknown): asserts ok {
  if (!ok) throw new Refusal(400, 'invalid')
}
export const text = (value: unknown, max: number, required = false) => {
  requireInput(typeof value === 'string' && value.length <= max && (!required || value.trim()))
  requireInput(
    !Array.from(value).some((c) => c < ' ' && c !== '\n' && c !== '\r' && c !== '\t') &&
      !/[\u007f\u202a-\u202e\u2066-\u2069]/u.test(value),
  )
  return value.trim()
}
export function slug(value: unknown) {
  requireInput(isSlug(value))
  return value
}
export async function readBody(req: Request) {
  if (req.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase() !== 'application/json')
    throw new Refusal(415, 'type')
  const max = (photoLimit * 4) / 3 + 54000
  const reject = () => {
    throw new Refusal(413, 'large')
  }
  if (Number(req.headers.get('content-length')) > max) reject()
  const reader = req.body?.getReader()
  requireInput(reader)
  const decoder = new TextDecoder()
  let size = 0,
    content = ''
  for (;;) {
    const chunk = await reader.read()
    if (chunk.done) break
    size += chunk.value.byteLength
    if (size > max) {
      await reader.cancel()
      reject()
    }
    content += decoder.decode(chunk.value, { stream: true })
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(content + decoder.decode())
  } catch {
    throw new Refusal(400, 'invalid')
  }
  requireInput(isRecord(parsed))
  return parsed
}

// Accept only a small raster JPEG with bounded dimensions. Private review only.
// No SVG, EXIF, comments, or user-controlled content types or external fetches.
function checkPhoto(photo: string) {
  if (!photo) return
  requireInput(photo.startsWith('data:image/jpeg;base64,'))
  const encoded = photo.slice(23)
  requireInput(encoded.length <= (photoLimit * 4) / 3 && /^[a-zA-Z0-9+/]+={0,2}$/.test(encoded))
  let bytes: string
  try {
    bytes = atob(encoded)
  } catch {
    throw new Refusal(400, 'invalid')
  }
  const byte = (n: number) => bytes.charCodeAt(n)
  const word = (n: number) => byte(n) * 256 + byte(n + 1)
  requireInput(word(0) === 0xffd8 && word(bytes.length - 2) === 0xffd9)
  let frame = false
  for (let pos = 2; pos + 4 <= bytes.length;) {
    const marker = word(pos)
    const len = word(pos + 2)
    requireInput(len >= 2 && pos + len + 2 <= bytes.length)
    if (marker === 0xffda) {
      requireInput(frame)
      return
    }
    requireInput([0xffe0, 0xffdb, 0xffc0, 0xffc2, 0xffc4, 0xffdd].includes(marker))
    if (marker === 0xffc0 || marker === 0xffc2) {
      const h = word(pos + 5),
        w = word(pos + 7)
      requireInput(!frame && len >= 11 && w > 0 && h > 0 && Math.max(w, h) <= 1800)
      frame = true
    }
    pos += len + 2
  }
  throw new Refusal(400, 'invalid')
}
export function intake(value: unknown): Intake {
  requireInput(isRecord(value))
  const { kind, fullBuild } = value
  requireInput(isKind(kind) || kind === 'evidence')
  requireInput(typeof fullBuild === 'boolean' && (!fullBuild || kind === 'request'))
  const named = kind === 'request' || kind === 'fix'
  const hardware = text(value.hardware, 160, named)
  const target = value.target === '' ? '' : slug(value.target)
  const description = text(value.description, 1600, kind !== 'request' && kind !== 'evidence')
  const outcome = text(value.outcome, 1200, kind === 'feature' || kind === 'bug')
  const reference = text(value.reference, 900)
  const context = text(value.context, 550)
  const link = text(value.link, 12000)
  const photo = text(value.photo, (photoLimit * 4) / 3 + 23)
  requireInput(!named || normalized(hardware))
  requireInput(named || !hardware)
  requireInput(kind === 'evidence' ? target && (description || reference || photo) : !target)
  if (link) {
    requireInput(link.startsWith('https://partscope.madtom.us/#') && !/[\s<>]/.test(link))
    const hash = link.split('#')[1] || ''
    requireInput(
      kind === 'fix'
        ? /^[a-z0-9][\w-]*(?:\/[\w.-]+)*$/.test(hash) && !hash.startsWith('build/')
        : (kind === 'fit' || fullBuild) && /^build\/list\/%7B.+%7D$/i.test(hash),
    )
  }
  checkPhoto(photo)
  return { kind, fullBuild, hardware, description, outcome, reference, context, link, target, photo }
}
export function matchKey(entry: Intake) {
  if (entry.kind === 'request') return (entry.fullBuild ? 'build:' : 'part:') + normalized(entry.hardware)
  if (entry.kind === 'evidence') return 'evidence:' + entry.target
  return entry.kind + ':' + normalized(entry.hardware + ' ' + entry.description).slice(0, 200)
}
