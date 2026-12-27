import test from 'node:test'
import assert from 'node:assert/strict'
import sharp from 'sharp'
import {mkdtempSync,mkdirSync,writeFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {lensStore} from '../tools/ps/release.mjs'
import {verifyLensAssets} from '../tools/ps/lens-audit.mjs'
test('发布后逐层从本机库和静态包回读，第三方原图不跟随公开资源',async t=>{
 const folder=mkdtempSync(join(tmpdir(),'ps-lens-'))
 t.after(()=>rmSync(folder,{recursive:true,force:true}))
 mkdirSync(join(folder,'assets'))
 const db=new Map(),lib={put:b=>(db.set('content',b),'content'),get:k=>db.get(k),cache:(x,y)=>y?db.set(x,y):db.get(x)}
 const put=(name,data)=>{writeFileSync(join(folder,'assets',name),data);return './assets/'+name}
 const id='specimen',store=lensStore(id,put,lib)
 const image=await sharp({create:{width:40,height:20,channels:3,background:'#161a2f'}}).composite([{input:{create:{width:12,height:8,channels:3,background:'#ffffff'}}}]).webp().toBuffer()
 const local=store.save('sample',image,{}),imageUrl=store.save('map',image,{redistributable:true})
 store.commit()
 assert.deepEqual(Object.keys(local),['localRef'])
 assert.equal(imageUrl,'./assets/map.webp')
 const sources=[{id:'s',...local,width:40,height:20},{id:'a',image:imageUrl,width:40,height:20}]
 const study={sources,microscopy:[{layers:['s','s','a'].map(source=>({source,crop:[0,0,40,20]}))}]}
 const read=()=>verifyLensAssets({id,study,folder,lib})
 assert.deepEqual(await read(),{chips:1,layers:3,sources:2,local:1,public:1,issues:[]})
 db.delete('content')
 assert.deepEqual((await read()).issues.map(x=>x.source),['s'])
 study.microscopy[0].layers[2].crop[2]=50
 assert.deepEqual((await read()).issues.map(x=>x.source),['s','a'])
})
