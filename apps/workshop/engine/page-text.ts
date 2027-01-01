import type { CheerioAPI } from 'cheerio'
import type { AnyNode } from 'domhandler'
import { excerpt } from './util.ts'

// Preserve inline SKU fragments such as F5-<strong>8000</strong>J4048.
// Text extracted for the candidate preview and the archived citation must agree.
const boundaries =
  'address,article,aside,blockquote,br,caption,dd,details,dialog,div,dl,dt,fieldset,figcaption,figure,footer,form,h1,h2,h3,h4,h5,h6,header,hgroup,hr,legend,li,main,nav,ol,option,p,pre,section,summary,table,tbody,td,tfoot,th,thead,tr,ul'
export function documentText($: CheerioAPI) {
  $('script,style,noscript,svg,iframe,template').remove()
  const out: string[] = []
  const blocks = new Set(boundaries.split(','))
  const stack: (AnyNode | ' ' | undefined)[] = [$('body')[0]]
  while (stack.length) {
    const n = stack.pop()
    if (!n) continue
    if (n === ' ') {
      out.push(' ')
      continue
    }
    if (n.type === 'text') {
      out.push(n.data)
      continue
    }
    const split = 'name' in n && blocks.has(n.name)
    if (split) {
      out.push(' ')
      stack.push(' ')
    }
    if ('children' in n) for (let i = n.children.length - 1; i >= 0; i--) stack.push(n.children[i])
  }
  return excerpt(out.join(''))
}
