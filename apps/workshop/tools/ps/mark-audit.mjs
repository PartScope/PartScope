// Mark evidence stays in the workshop. Match the decoded alpha, not PNG
// bytes: an exporter may change compression or the colour of laser etching.
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import sharp from 'sharp'
import { localMedia } from '../../engine/package-plates.mjs'
import { readHeader } from '../../engine/glb.mjs'

export function contourStats(alpha, width, height) {
  // Count enclosed transparent components. Ignore pinholes from antialiasing.
  const pixels = width * height
  const seen = new Uint8Array(pixels), queue = new Uint32Array(pixels)
  let holes=0,area=0,peak=0
  for(const a of alpha)peak=Math.max(peak,a)
  const opaque = i => alpha[i] > peak*.45
  for(let i=0;i<pixels;i++){
    if(opaque(i)){area++;continue}
    if(seen[i])continue
    let head=0,tail=0,border=false
    const push=n=>{
      if(!seen[n]&&!opaque(n)){queue[tail++]=n;seen[n]=1}
    }
    push(i)
    while(head<tail){
      const n=queue[head++],x=n%width
      if(x===0||x===width-1||n<width||n>=pixels-width)border=true
      if(x>0)push(n-1)
      if(x<width-1)push(n+1)
      if(n>=width)push(n-width)
      if(n<pixels-width)push(n+width)
    }
    if(!border&&tail>=Math.max(4,pixels*.00001))holes++
  }
  return {holes,area}
}

function texturesByOwner(g){
  const map=new Map()
  const visited=new Set()
  const walk=(i,parent)=>{
    if(visited.has(i))return
    visited.add(i)
    const node=g.nodes[i],owner=node.extras?.partscopeId||parent
    if(owner&&node.mesh!=null){
      if(!map.has(owner))map.set(owner,new Set())
      for(const primitive of g.meshes[node.mesh].primitives){
        const material=g.materials?.[primitive.material]
        const tex=g.textures?.[material?.pbrMetallicRoughness?.baseColorTexture?.index]
        if(tex?.source!=null&&['BLEND','MASK'].includes(material?.alphaMode))map.get(owner).add(tex.source)
      }
    }
    for(const child of node.children||[])walk(child,owner)
  }
  for(const n of g.scenes[g.scene||0].nodes)walk(n)
  return map
}

const decode=image=>sharp(image,{limitInputPixels:32000000,failOn:'error'})
export async function auditMarks(dir,bytes,findings){
  let spec
  try{spec=JSON.parse(readFileSync(resolve(dir,'packages.json'),'utf8').replace(/^\uFEFF/,''))}
  catch{return []} // Existing package reader reports malformed files.
  const records=[]
  let binding
  for(const q of Array.isArray(spec?.packages)?spec.packages:[]){
    const fail=msg=>findings.push(String(q?.id)+' · '+msg)
    if(/(?:厂标|商标|徽标|logo|字标).{0,10}(?:简写为|用文字代替|用字母代替)|(?:mark|logo) (?:replaced by|abbreviated (?:as|to)) /i.test(q?.note||'')){
      fail('标志被简写或用普通文字代替，请按同版轮廓重建')
    }
    if(q?.marks===undefined)continue
    if(!Array.isArray(q.parts)||!Array.isArray(q.marks)||!q.marks.length||!q.parts?.length||!q.ink||!q.side||!q.proof||!q.raw){
      fail('图形标志须附参考、透明层、上模和侧光对照');continue
    }
    try{
      const original=decode(localMedia(dir,q.ink))
      const {width,height,hasAlpha}=await original.metadata()
      if(!hasAlpha)throw Error('标志缺少透明层')
      for(const m of q.marks){
        if(!m?.label?.trim()||!['vector','traced'].includes(m.method)||
          !Array.isArray(m.rect)||m.rect.length!==4||!m.rect.every(Number.isSafeInteger)||
          !Number.isInteger(m.minHoles)||m.minHoles<0)throw Error('待核标志轮廓来源、像素矩形和最少内孔数')
        const [left,top,w,h]=m.rect
        if(left<0||top<0||w<=0||h<=0||left+w>width||top+h>height||w*h>8000000)throw Error('标志像素矩形无效')
        const crop=await original.clone().extract({left,top,width:w,height:h}).extractChannel('alpha').raw().toBuffer()
        const {holes,area}=contourStats(crop,w,h)
        if(!area||area===w*h||holes<m.minHoles)fail(m.label+' 标志轮廓或镂空不符，检测到 '+holes+' 个内孔')
        records.push({id:q.id,label:m.label,holes,area,width:w,height:h})
      }
      if(!binding){
        const {desc,bin}=readHeader(bytes)
        binding={g:desc,bin,owners:texturesByOwner(desc)}
      }
      const {g,bin,owners}=binding
      const src=await original.extractChannel('alpha').raw().toBuffer()
      const matches=new Map()
      for(const owner of q.parts){
        let ok=false
        for(const i of owners.get(owner)||[]){
          if(!matches.has(i)){
            const view=g.bufferViews[g.images[i].bufferView],start=bin+(view.byteOffset||0)
            const image=decode(bytes.subarray(start,start+view.byteLength))
            const meta=await image.metadata()
            matches.set(i,meta.hasAlpha&&meta.width===width&&meta.height===height&&
              src.equals(await image.extractChannel('alpha').raw().toBuffer()))
          }
          if(matches.get(i)){ok=true;break}
        }
        if(!ok)fail(owner+' 未绑定与对照一致的标志透明层')
      }
    }catch(error){fail('标志校验失败 · '+error.message)}
  }
  return records
}
