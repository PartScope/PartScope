import type { RecipeContext, RecipeKit } from './types.ts'
import { form } from './forming.ts'
import { kit } from './kit.ts'
import { processor } from './cpu.ts'
import { graphics } from './graphics.ts'
import { fan } from './fan.ts'
export { sizes } from './kit.ts'

export function buildComponent(context: RecipeContext) {
  const k: RecipeKit = kit(context)
  const make = { cpu: processor, gpu: graphics, fan }
  const kind = context.product?.kind || 'cpu'
  const build = kind === 'ram' || kind === 'ssd' ? undefined : make[kind]
  if (!build) throw new Error('未安装相应的配方渲染器')
  build(k)
  k.finish()
  form(context)
}
