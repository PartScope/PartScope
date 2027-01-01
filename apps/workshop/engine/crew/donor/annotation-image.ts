import { at } from '../../coordinates.ts'
import { requireValue } from '../../util.ts'
import type { Specimen } from './annotation-survey.ts'
import type { LayoutData } from './annotation-ops.ts'
import type { XY } from '../../project-types.ts'
import type { PixelBox } from './annotation-frame.ts'
import sharp from 'sharp'
import { rectCorners } from '../../../lib/spatial.ts'
import { picture } from '../evidence/reference.ts'
import { sample } from './annotation-frame.ts'
import { audit } from './annotation-survey.ts'

export function regionsOf(specimen: Specimen, state: LayoutData, selection: string, crop?: number[]) {
  const r = audit(specimen, state.parts, state.unresolved)
  const uncovered = r.uncovered.filter((p) => !state.unresolved.some((u) => p.id === u.region))
  const matches = selection === 'all' ? specimen.regions : selection === 'open' ? uncovered : r.pending
  if (!crop) return matches
  const x = at(crop, 0),
    y = at(crop, 1),
    w = at(crop, 2),
    h = at(crop, 3)
  return matches.filter(
    (p) => p.center[0] >= x && p.center[0] <= x + w && p.center[1] >= y && p.center[1] <= y + h,
  )
}
export async function annotatedImage(
  specimen: Specimen,
  bytes: Buffer,
  state: LayoutData,
  options: Parameters<typeof picture>[1] & { overlay?: string; labels?: boolean },
) {
  const { frame, fit, zones, source } = specimen.basis
  const result = await picture(bytes, options, source)
  if (!options.overlay || options.overlay === 'none') return result
  const [x, y, w, h] = result.region,
    [W, H] = result.display
  const X = (q: number) => ((q - x) * W) / w,
    Y = (q: number) => ((q - y) * H) / h
  function poly(corners: XY[], color: string, fill = 0.08) {
    const pts = corners.map((p) => X(p[0]) + ',' + Y(p[1])).join(' ')
    return (
      '<polygon points="' +
      pts +
      '" stroke="' +
      color +
      '" stroke-width="1.2" fill="' +
      color +
      '" fill-opacity="' +
      fill +
      '"/>'
    )
  }
  function caption([x, y]: XY | PixelBox, text: string, color: string) {
    return (
      '<text x="' +
      X(x) +
      '" y="' +
      Y(y) +
      '" font-family="Arial" font-weight="bold" font-size="12" stroke="#020407" stroke-width="2.6" paint-order="stroke" fill="' +
      color +
      '">' +
      text +
      '</text>'
    )
  }
  const body: string[] = []
  for (const r of zones) {
    const radius = r.shape === 'circle' ? requireValue(r.r, 'Missing hole radius') : 0
    const outline =
      r.shape === 'circle'
        ? Array.from({ length: 32 }, (_, i) => [
            r.x + radius * Math.cos((i * Math.PI) / 16),
            r.y + radius * Math.sin((i * Math.PI) / 16),
          ])
        : rectCorners(r)
    body.push(
      poly(
        outline.map((p) => sample(frame, fit, p)),
        '#ff5463',
        0.22,
      ),
    )
  }
  for (const part of state.parts) {
    const points = rectCorners(part).map((p) => sample(frame, fit, p))
    body.push(poly(points, '#36ffac'))
    if (options.labels && options.overlay === 'measure')
      body.push(caption(part.sourceBox, part.id, '#36ffac'))
  }
  if (options.overlay !== 'measure') {
    const regions = regionsOf(specimen, state, options.overlay, result.region)
    for (const r of regions) {
      const [a, b, w, h] = r.box
      const color = r.area >= 14 ? '#ffe200' : '#4be4ff'
      body.push(
        poly(
          [
            [a, b],
            [a + w, b],
            [a + w, b + h],
            [a, b + h],
          ],
          color,
        ),
      )
      if (options.labels) body.push(caption([a, b - 0.5], r.id, color))
    }
  }
  const vector =
    '<svg xmlns="http://www.w3.org/2000/svg" width="' + W + '" height="' + H + '">' + body.join('') + '</svg>'
  return {
    ...result,
    image: await sharp(result.image)
      .composite([{ input: Buffer.from(vector) }])
      .png()
      .toBuffer(),
    key: '绿色为实测重投影，红色仅示禁放范围，黄色为待查光斑，蓝色为小光斑。如有重叠请放大核对裸原片。',
  }
}
