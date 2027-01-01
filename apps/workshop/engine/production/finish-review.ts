import { readFileSync, statSync, writeFileSync, mkdirSync } from 'node:fs'
import { resolve, dirname } from 'node:path'
import sharp from 'sharp'
import { need, sha } from '../util.ts'
import { runAstra, requested } from '../astra.ts'

// Local CLI only. The review receives a downsampled, metadata-free contact
// sheet. There is no agent-facing path argument or automatic network upload.
export async function finishReview(
  files: string[],
  options: { out?: string; ai?: boolean } = {},
  agent = runAstra,
) {
  need(
    files.length >= 2 && files.length <= 6 && files.length % 2 === 0,
    '每组传入一张渲染和一张实拍，限 1 至 3 组',
  )
  const cols = 1180,
    rows = 730,
    inputs: { input: Buffer; left: number; top: number }[] = []
  const filesHash: string[] = []
  for (const [i, f] of files.entries()) {
    const info = statSync(f)
    need(info.isFile() && info.size < 32 * 1024 ** 2, '评审图须小于 32 MiB')
    const bytes = readFileSync(f),
      img = sharp(bytes, { limitInputPixels: 36000000 })
    const { format } = await img.metadata()
    need(['jpeg', 'png', 'webp', 'avif'].includes(format), '只允许 JPEG、PNG、WebP 或 AVIF 实拍和截图')
    filesHash.push(sha(bytes))
    const input = await img
      .rotate()
      .resize(cols - 8, rows - 8, { fit: 'contain', background: '#303238' })
      .flatten({ background: '#303238' })
      .png()
      .toBuffer()
    inputs.push({ input, left: 4 + (i % 2) * cols, top: 4 + Math.floor(i / 2) * rows })
  }
  const image = await sharp({
    create: { width: cols * 2, height: (rows * files.length) / 2, channels: 3, background: '#787878' },
  })
    .composite(inputs)
    .png()
    .toBuffer()
  const prompt =
    '每一行左边是待评的同一产品实时渲染、右边是参考照片。忽略文字浮层。考虑曝光、光源、角度、视距可能不同，只比较能辨认的细节。按优先级列 0 至 7 项差异，包括可见表面、反射、微形体、透射等。part 包含行号。分别描述左图、右图、可执行修正及旋转模型时的检验方式。没有依据的项写明局限。不要仅凭照片断言具体化学成分。'
  const issues = options.ai ? await agent({ mode: 'material', prompt, image }) : []
  const result = {
    version: 1,
    kind: 'appearance-review',
    files: filesHash,
    comparison: sha(image),
    model: options.ai ? requested : null,
    issues,
    approval: false,
  }
  if (options.out) {
    const file = resolve(options.out)
    need(!files.some((f) => [file, file + '.png'].includes(resolve(f))), '不能覆盖输入图')
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file + '.png', image)
    writeFileSync(file, JSON.stringify(result, null, 2))
  }
  return result
}
