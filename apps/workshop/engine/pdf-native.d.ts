// PDF.js uses @napi-rs/canvas in Node. The bundled declarations expose
// only the browser context, so describe the native render path separately.
import type { SKRSContext2D } from '@napi-rs/canvas'
import type { RenderParameters, RenderTask } from 'pdfjs-dist/types/src/display/api.js'
declare module 'pdfjs-dist/types/src/display/api.js' {
  interface PDFPageProxy {
    render(
      params: Omit<RenderParameters, 'canvas' | 'canvasContext'> & {
        canvas: null
        canvasContext: SKRSContext2D
      },
    ): RenderTask
  }
}
