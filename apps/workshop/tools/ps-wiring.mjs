// Read-only report. Raw videos and private notes never enter the model bundle.
import {existsSync,readFileSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {coverage} from './ps/wiring.mjs'
import {inspectChassis} from './ps/chassis.mjs'
const args=process.argv.slice(2),dir=resolve(args.find(s=>!s.startsWith('--'))||'.')
const get=file=>JSON.parse(readFileSync(join(dir,file),'utf8').replace(/^\uFEFF/,''))
const ledger=get('evidence/wiring.json')
const plan=existsSync(join(dir,'chassis.json'))?get('chassis.json'):null
if(plan?.routing){
  const {issues}=inspectChassis(plan,get('product.json'))
  if(issues.length)throw Error(issues.join('\n'))
}
const report=coverage(ledger,plan?.routing)
if(args.includes('--json'))console.log(JSON.stringify(report,null,2))
else{
  console.log('机箱走线 · '+report.videos+' 条视频 · '+report.independent+' 台可辨实装 · '+report.shots+' 个镜头 · '+report.zones+' 个区域 · '+report.patterns+' 条建议')
  console.table(report.layouts)
  console.log('尚无公开建议的线种 · '+(report.missing.join(' / ')||'无'))
}
