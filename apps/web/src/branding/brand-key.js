// Used by both the product header and the workshop's pre-publication notice.
export function brandKey(value){
 return String(value||'').normalize('NFKC').toLowerCase().replace(/[^a-z0-9\p{Script=Han}]/gu,'')
}

// Older cards have only a manufacturer. Match the edition, never the component
// list (a case bundled with a fan is not necessarily a collaboration).
const editions = {
 'lian-li-a4-h2o-x5': ['lianli','DAN Cases'],
 'noctua4080': ['asus','Noctua'],
 'prime-tx-1600-noctua-edition': ['seasonic','Noctua'],
 'antec-flux-pro-noctua-edition': ['antec','Noctua'],
}

export function productBrands(p,marks){
 const list=[],seen=new Set()
 function add(value){
  if(typeof value!=='string'||!value.trim())return
  let name=value.trim(),key=brandKey(name)
  if(!Object.hasOwn(marks,key)){
   const alias=Object.keys(marks).find(k=>marks[k].cn===name)
   if(alias)key=alias
  }
  if(!key||seen.has(key))return
  seen.add(key)
  list.push({name,key})
 }
 String(p.brand||'').split(/\s*×\s*/).forEach(add)
 // Explicit credits supersede the legacy cards, including a deliberate empty list.
 if(Array.isArray(p.coBrands)){
  p.coBrands.forEach(add)
  return list
 }
 const edition=Object.hasOwn(editions,p.id)&&editions[p.id]
 if(edition&&edition[0]===list[0]?.key)add(edition[1])
 if(list.length===1&&typeof p.cn==='string'){
  const credits=p.cn.replace(/\s*联名(?:电源|版)?$/,'').split(/\s*×\s*/)
  if(credits.length>1&&[list[0].key,brandKey(marks[list[0].key]?.cn)].includes(brandKey(credits[0])))
   credits.slice(1).forEach(add)
 }
 return list
}
