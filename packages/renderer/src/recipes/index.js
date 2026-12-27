import { form } from './forming.js'
import { kit } from './kit.js'
import { processor } from './cpu.js'
import { graphics } from './graphics.js'
import { fan } from './fan.js'
export { sizes } from './kit.js'

export function buildComponent(context) {
  const k = kit(context)
  k.product = context.product
  k.standard = context.options?.standard
  k.workshop = !!context.options?.workshop
  const make = { cpu: processor, gpu: graphics, fan }
  const build = make[context.product?.kind || 'cpu']
  if (!build) throw new Error('未安装相应的配方渲染器')
  build(k)
  k.finish()
  form(context)
}
