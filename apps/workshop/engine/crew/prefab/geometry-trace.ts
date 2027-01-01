import type { XY } from '../../project-types.ts'
import type { PrintRow } from './geometry-ink.ts'
import sharp from 'sharp'
import { need, round } from '../../util.ts'
import { wordFont } from './geometry-type.ts'

// Otsu separation in an explicitly selected channel. A color-distance
// threshold can isolate a printed coating from a reflective substrate.
function otsu(data: Buffer) {
  const hist = new Uint32Array(256)
  let sum = 0
  for (const v of data) {
    hist[v] = hist[v]! + 1
    sum += v
  }
  let best = -1,
    threshold = 128,
    a = 0,
    n = 0,
    last = 0
  for (let i = 0; i < 255; i++) {
    n += hist[i]!
    a += i * hist[i]!
    if (!n || n === data.length) continue
    const delta = n * sum - data.length * a,
      score = (delta * delta) / (n * (data.length - n))
    if (score > best) {
      best = score
      threshold = i
      last = i
    } else if (score === best) last = i
  }
  need(best > 0, '原片字框无足够的明暗对比')
  return Math.round((threshold + last) / 2)
}
const dist = ([x, y]: XY, [a, b]: XY, [c, d]: XY) => {
  const u = c - a,
    v = d - b,
    t = Math.min(1, Math.max(0, ((x - a) * u + (y - b) * v) / (u * u + v * v || 1)))
  return (x - a - t * u) ** 2 + (y - b - t * v) ** 2
}
// Iterative simplification, capped independently of caller input.
function reduce(pts: XY[], eps: number) {
  if (!pts.length) return []
  let far = 0,
    at = 0
  pts.forEach((p, i) => {
    const d = dist(p, pts[0]!, pts[0]!)
    if (d > far) {
      far = d
      at = i
    }
  })
  if (!far) return []
  const keep = new Set([0, at]),
    queue: XY[] = [
      [0, at],
      [at, pts.length - 1],
    ]
  let budget = 2500000
  while (queue.length) {
    const [a, b] = queue.pop()!
    let first = 0,
      d = eps ** 2
    for (let i = a + 1; i < b; i++) {
      need(--budget > 0, '字标路径过细，请收紧框或降低噪声')
      const q = dist(pts[i]!, pts[a]!, pts[b]!)
      if (q > d) {
        first = i
        d = q
      }
    }
    if (first) {
      keep.add(first)
      queue.push([a, first], [first, b])
    }
  }
  return [...keep].sort((a, b) => a - b).map((i) => pts[i]!)
}
function trace(mask: Buffer, w: number, h: number, min: number, eps: number) {
  const at = (x: number, y: number) => x >= 0 && x < w && y >= 0 && y < h && mask[y * w + x]
  const step = w + 1,
    delta = [1, step, -1, -step],
    edges = new Set<number>()
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      if (!at(x, y)) continue
      const n = y * step + x
      if (!at(x, y - 1)) edges.add(n * 4)
      if (!at(x + 1, y)) edges.add((n + 1) * 4 + 1)
      if (!at(x, y + 1)) edges.add((n + step + 1) * 4 + 2)
      if (!at(x - 1, y)) edges.add((n + step) * 4 + 3)
      need(edges.size < 130000, '字框纹理过密，需更清晰的单色轮廓')
    }
  const found: XY[][] = []
  // Each edge is directed clockwise with fill on the right. Negative
  // winding retains the counter of a letter after converting to Y-up.
  for (const first of edges) {
    let e = first,
      area = 0,
      prev = -1
    const points: XY[] = []
    for (;;) {
      need(edges.delete(e), '字标边界未闭合')
      const d = e % 4,
        start = e >> 2,
        next = start + delta[d]!
      const x = start % step,
        y = (start / step) | 0
      if (d !== prev) points.push([x, y])
      prev = d
      area += x * ((next / step) | 0) - y * (next % step)
      if (next === first >> 2) break
      e = -1
      for (const r of [1, 0, 3]) {
        const t = next * 4 + ((d + r) % 4)
        if (edges.has(t)) {
          e = t
          break
        }
      }
    }
    if (Math.abs(area) < min * 2) continue
    points.push(points[0]!)
    const path = reduce(points, eps)
    if (path.length >= 3) found.push(path)
  }
  need(found.length > 0 && found.length <= 512, '未找到清晰、可分离的原始字样，调整阈值或原片框')
  return found
}
export async function lettering(bytes: Buffer, q: PrintRow) {
  const [u, v, a, b] = q.box
  need(
    Number.isInteger(u) &&
      Number.isInteger(v) &&
      Number.isInteger(a) &&
      Number.isInteger(b) &&
      a >= 9 &&
      b >= 5 &&
      a * b <= 480000,
    '字标只接受整数原片框，最小 9 × 5 像素',
  )
  const ratio = Math.min(
    6,
    Math.max(1, Math.floor(Math.min(2600 / a, 1450 / b, Math.sqrt(2_000_000 / (a * b))))),
  )
  const w = a * ratio,
    h = b * ratio
  const { data, info } = await sharp(bytes, { pages: 1, limitInputPixels: 150000000 })
    .autoOrient()
    .extract({ left: u, top: v, width: a, height: b })
    .removeAlpha()
    .toColourspace('srgb')
    .resize(w, h, { fit: 'fill', kernel: 'lanczos3' })
    .raw()
    .toBuffer({ resolveWithObject: true })
  need(info.channels === 3, '原始图像颜色通道不支持提取')
  const gray = Buffer.alloc(w * h)
  const color = q.match
    ?.slice(1)
    .match(/../g)
    ?.map((v) => parseInt(v, 16))
  if (q.channel === 'distance') need(color, '颜色距离模式需填写 match 参考色')
  const [red = 0, green = 0, blue = 0] = color ?? []
  for (let i = 0; i < gray.length; i++) {
    const r = data[i * 3]!,
      g = data[i * 3 + 1]!,
      b = data[i * 3 + 2]!
    const l =
      q.channel === 'red'
        ? r
        : q.channel === 'green'
          ? g
          : q.channel === 'blue'
            ? b
            : q.channel === 'chroma'
              ? Math.max(r, g, b) - Math.min(r, g, b)
              : q.channel === 'distance'
                ? Math.hypot(r - red, g - green, b - blue) / Math.sqrt(3)
                : 0.2126 * r + 0.7152 * g + 0.0722 * b
    gray[i] = Math.round(l)
  }
  const threshold = q.threshold ?? otsu(gray)
  let used = 0
  for (let i = 0; i < gray.length; i++) {
    const ink = q.polarity === 'light' ? gray[i]! > threshold : gray[i]! <= threshold
    gray[i] = Number(ink)
    used += Number(ink)
  }
  const coverage = used / gray.length
  need(
    coverage > 0.008 && coverage < 0.68,
    '字标前景占比 ' + round(coverage * 100, 1) + '%，请调整极性、阈值或字框，勿以整图作字层',
  )
  const contours = trace(gray, w, h, q.minArea * ratio * ratio, q.smooth * ratio)
  const word = wordFont(contours, w, h)
  return {
    word,
    details: {
      method: 'contour-ttf',
      threshold,
      coverage: round(coverage, 5),
      points: word.points,
      contours: word.contours,
      font: word.sha256,
    },
  }
}
