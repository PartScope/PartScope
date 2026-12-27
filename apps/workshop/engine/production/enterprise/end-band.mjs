import {need} from '../../util.mjs'
import {solids} from '../solids.mjs'

// Visible, wrap-around metal end caps. A number of grey two-terminal parts
// have the same exterior. Neither electrical value nor internal winding is
// inferred from the shape.
export async function bands({f,p}){
 const [l,w,h]=f.size,t=p.enterprise.length
 need(f.kind==='passive'&&f.scope==='common'&&f.pins===2&&f.mount==='smd'&&l>w&&w>.92&&h<1.38&&t<l*.32&&!p.artwork,'双端包边实测外形不符合限制')
 const s=solids()
 const nickel=[[.653,.631,.603],.905,.318]
 const mix=[[.174,.154,.139],.107,.59]
 s.rect('ceramic',0,0,0,l-2*t+.064,w-.027,h-.026,.072,mix)
 for(const side of [-1,1])s.rect('nickel electrode',side*(l-t)/2,0,0,t,w,h,.073,nickel)
 return s.write()
}
