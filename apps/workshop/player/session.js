import {banks,drives,initial,selectProfile} from './routing.js'
const pages=['model','io','specs']
const modes=['assembly','inside','explode','trace']
const cameras=['angle','front','back','side']
export const defaults={page:'model',part:'',mode:'assembly',cam:'angle',length:0,hole:0,lines:true,amount:.72,tags:false,clay:false}
export function readState(index,raw=location.hash.slice(1)){
 const params=new URLSearchParams(raw)
 const field=(key,list)=>list.find(k=>k===params.get(key)||params.has(k))||list[0]
 const page=field('page',pages)
 const sel=(params.get('part')||params.get('node')||[...params.keys()].find(k=>Object.hasOwn(index,k.toUpperCase())||Object.hasOwn(banks,k.toUpperCase()))||'').toUpperCase()
 const part=Object.hasOwn(index,sel)||Object.hasOwn(banks,sel)||sel==='ATX'?sel:''
 const mode=field('mode',modes),cam=field('cam',cameras)
 const hole=part==='ATX'&&/^[1-9]$/.test(params.get('hole'))?Number(params.get('hole')):0
 const length=(part==='M2'?[60,80,110]:drives[part]?.sizes||[]).find(n=>n===+params.get('length'))||0
 const amount=params.has('amount')?Math.max(0,Math.min(1,Number(params.get('amount'))||0)):defaults.amount
 const profile=selectProfile({...initial,...Object.fromEntries(Object.keys(initial).filter(k=>params.has(k)).map(k=>[k,params.get(k)]))},'cpu',params.get('cpu')||initial.cpu)
 return {...defaults,profile,page,part,mode,cam,length,amount,hole,lines:params.get('lines')!=='0',tags:params.get('tags')==='1',clay:params.get('clay')==='1'}
}
export function fragment(state,prefix=''){
 const q=new URLSearchParams()
 if(state.page!=='model')q.set(state.page,'')
 if(state.part)q.set('part',state.part)
 if(state.mode!=='assembly')q.set('mode',state.mode)
 if(state.cam!=='angle')q.set('cam',state.cam)
 if(state.length)q.set('length',state.length)
 if(state.hole)q.set('hole',state.hole)
 if(!state.lines)q.set('lines','0')
 if(state.tags)q.set('tags','1')
 if(state.clay)q.set('clay','1')
 if(state.mode==='explode'&&state.amount!==defaults.amount)q.set('amount',+state.amount.toFixed(3))
 for(const k of Object.keys(initial))if(initial[k]!==state.profile[k])q.set(k,state.profile[k])
 const str=q.toString().replace(/^(io|specs)=(?=&|$)/,'$1')
 if(prefix)return '#'+prefix+(str?'/'+str:'')
 return str?'#'+str:location.pathname+location.search
}
export const grades={verified:'原厂资料',observed:'照片可见',inferred:'部分推定',corroborated:'多源印证',unknown:'待核实'}
export const groupNames={DDR5:'DDR5 内存',PCIE:'PCIe 扩展槽',M2:'M.2 固态硬盘',PCH:'X870E 双芯片组',USB4:'USB4 Type-C',ATX:'主板安装孔'}
export const groupInfo={
 M2:'四块散热盖板已分离。半透明区域表示盘体占用范围，圆点表示不同长度的固定位置。',
 PCH:'两枚芯片串联。上、下封装与一级、二级的对应关系为推定。点击任意一枚查看连接分配。',
 DDR5:'两个独立通道各接一个插槽，合计最高 128 GB。每通道只有一个负载，无需区分双槽菊花链或 T 型分支。',
 PCIE:'两条长槽由处理器直连，两条短槽接第二颗芯片组。物理长度与实际通道宽度分别列出。',
 USB4:'两只 Type-C 共享 ASM4242。单口标称 40 Gbps，支持通过核显输出 DP 1.4，最高 4K 120 Hz。',
 ATX:'M2_2 盖板已移开，露出中部安装位。点选编号检查每处通孔及护罩避让。'
}
export const nearby={
 WIFI:['M2_WIFI1','WIFI_CAN','ANTENNA','RTL8126'],WIFI_CAN:['WIFI','M2_WIFI1'],M2_WIFI1:['WIFI','WIFI_CAN'],
 RTL8126:['RJ45','WIFI','ALC4080'],RJ45:['RTL8126','LAN_USB','WIFI'],ANTENNA:['WIFI','WIFI_CAN'],
 ALC4080:['IO_AUDIO','JAUD1','AUDIO_CAPS'],IO_AUDIO:['ALC4080','JAUD1'],AUDIO_CAPS:['ALC4080','AUDIO_GUARD'],
 IO_ARMOR:['IO_SHIELD','USB_BOARD','VRM_TOWER'],IO_SHIELD:['HDMI','USB_C1','USB_C2','USB_C3','IO_USB1','IO_USB2','IO_USB3','IO_KEYS','PS2','RJ45','LAN_USB','ANTENNA','IO_AUDIO'],
 AM5:['LOAD_PLATE','SOCKET_CAP','SOCKET_BACK'],SOCKET_BACK:['AM5','REAR_PLATE'],REAR_PLATE:['SOCKET_BACK','NCT6687','IT8857FN','GEN4_MUX'],
 VRM_TOWER:['HEATPIPE','VRM_BEAM','VRM_L','PWM'],VRM_L:['VRM_T','PWM','RT3672'],VRM_T:['VRM_L','VRM_BEAM','HEATPIPE'],PWM:['VRM_L','VRM_T','RT3672'],
 USB4:['USB_C3','USB_BOARD'],ASM4242:['USB_C1','USB_C2','M2_2','USB_BOARD','USB_COOLER','ASM1543','RTS2151'],USB_BOARD:['RTS5420','ASM4242','USB_COOLER'],
 USB_C1:['USB_C2','ASM4242','M2_2'],USB_C2:['USB_C1','ASM4242','M2_2'],USB_C3:['USB_C1','USB_C2'],
 PCH1:['PCH2','PCH_SINK'],PCH2:['PCH1','PCH_SINK'],JUSBC1:['PD_PWR1','JUSB1','JUSB2'],PCI_E1:['PCI_E2','EZ_RELEASE','PCIE_PWR1'],PCI_E2:['PCI_E1','PCI_E3'],PCI_E3:['M2_5','PCI_E4'],PCI_E4:['PCI_E3','M2_5'],
 M2_1:['M2_2','COVER1'],M2_2:['ASM4242','COVER2'],M2_3:['M2_4','COVER34'],M2_4:['M2_3','COVER34'],M2_5:['PCI_E3','COVER5'],
 DIMMA2:['DIMMB2','DDR5'],DIMMB2:['DIMMA2','DDR5'],PCB:['ATX','REAR_PLATE','SOCKET_BACK'],ATX:['REAR_PLATE','AUDIO_GUARD','COVER2']
}
export function keyForSpec(field){
 const key=field.match(/^(M2_\d|PCI_E\d)/)?.[1]
 if(key)return key
 const groups=[[/主板|板型|尺寸|板号/,'PCB'],[/插座|^适用处理器/,'AM5'],[/芯片组/,'PCH'],[/内存/,'DDR5'],[/显卡/,'PCIE'],[/SATA/,'SATA_P34'],[/M\.2|存储|RAID/,'M2'],[/音频|PDIF/,'ALC4080'],[/USB4/,'USB4'],[/前置 USB-C/,'JUSBC1'],[/前置 USB/,'JUSB1'],[/USB/,'IO_SHIELD'],[/有线网络/,'RTL8126'],[/无线|蓝牙/,'WIFI'],[/视频/,'HDMI'],[/供电/,'ATX_PWR1'],[/风扇/,'CPU_FAN1'],[/BIOS/,'BIOS'],[/I\/O/,'NCT6687']]
 return groups.find(([p])=>p.test(field))?.[1]
}
export function flagsFor(id,top){
 return Array.from(new Set(Object.values(top).filter(v=>!id||v.parent===id).map(v=>v.tag)))
}
