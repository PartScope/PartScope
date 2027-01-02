// SPDX-License-Identifier: AGPL-3.0-only
import { photoLimit } from '../../../../community/contract.ts'

const prefix = 'data:image/jpeg;base64,'

// Browsers can add an ICC profile or EXIF block even after redrawing to an sRGB
// canvas. Drop application metadata before uploading. Keep JFIF and the scan data.
export function reviewJpeg(data: string) {
  if (!data.startsWith(prefix) || data.length > (photoLimit * 4) / 3 + prefix.length + 65536) return ''
  const bytes = atob(data.slice(prefix.length))
  const word = (i: number) => bytes.charCodeAt(i) * 256 + bytes.charCodeAt(i + 1)
  if (word(0) !== 0xffd8 || word(bytes.length - 2) !== 0xffd9) return ''
  const chunks = [bytes.slice(0, 2)]
  for (let pos = 2; pos + 4 <= bytes.length;) {
    const marker = word(pos)
    const len = word(pos + 2)
    const end = pos + 2 + len
    if (len < 2 || end > bytes.length) return ''
    if (marker === 0xffda) {
      const encoded = btoa(chunks.join('') + bytes.slice(pos))
      return encoded.length <= (photoLimit * 4) / 3 ? prefix + encoded : ''
    }
    if ((marker < 0xffe1 || marker > 0xffef) && marker !== 0xfffe) chunks.push(bytes.slice(pos, end))
    pos = end
  }
  return ''
}
