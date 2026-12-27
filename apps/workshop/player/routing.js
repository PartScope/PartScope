// Board-specific, auditable interaction model. This is a signal diagram, not a physical netlist.
// MSI MEG X870E UNIFY-X MAX (MS-7E73), Chinese user manual pp. 17–25, 34, 37, 54, 83.
export const manual='https://download-2.msi.com/archive/mnu_exe/mb/MEGX870EUNIFY-XMAX_SChinese.pdf'
export const msiSpec='https://www.msi.com/Motherboard/MEG-X870E-UNIFY-X-MAX/Specification'
export const palette={5:'#ffac47',4:'#54e4d0',3:'#a696ff',up:'#d2d9eb',mem:'#8dc5fe',usb:'#80aaff',usb4:'#fd8bcf',std:'#a7c780',off:'#888d99'}
export const linksLegend={5:'PCIe 5.0',4:'PCIe 4.0',3:'PCIe 3.0',up:'PCIe ×4 级联',mem:'DDR5',usb:'USB',usb4:'USB4',std:'外设'}
export const initial={cpu:'full',gpu:'one',shared:'split',lower:'ssd'}
export const cpus={full:'Ryzen 9000 / 7000',mid:'Ryzen 8700 / 8600 / 8400',low:'Ryzen 8500 / 8300'}
export const decisions={
 gpu:['显卡通道',[['one','单卡 ×16'],['dual','双卡 ×8 + ×8']]],
 shared:['M2_2 与 USB4',[['usb','USB4 优先'],['split','同时使用'],['ssd','SSD ×4']]],
 lower:['M2_5 与 PCI_E3',[['ssd','使用 M2_5'],['slot','启用 PCI_E3']]]
}
export function selectProfile(s,k,v){
 const next={...s,[k]:v}
 if(!Object.hasOwn(cpus,next.cpu))next.cpu=initial.cpu
 for(const id of Object.keys(decisions))if(!decisions[id][1].some(([n])=>next[id]===n))next[id]=initial[id]
 if(next.cpu!=='full')next.gpu='one'
 if(next.cpu==='low')next.shared='usb'
 if(k==='cpu'&&s.cpu==='low'&&v!=='low')next.shared='split'
 return next
}
export const names={AM5:'AM5 插座',PCH1:'芯片组 1',PCH2:'芯片组 2',PCIE:'PCIe 扩展',M2:'M.2 存储',DDR5:'DDR5 内存',IO_SHIELD:'后置 I/O',VRM:'供电与散热',NETWORK:'网络与音频',POWER:'电源接口',EDGE:'风扇与排针',USB:'USB 接口',REAR_PLATE:'金属背板',BODY:'全部分件',ASM4242:'ASM4242',RTL8126:'RTL8126',WIFI:'Wi-Fi 7',ALC4080:'ALC4080',PS2:'PS/2',AUDIO:'音频系统',LAN_USB:'USB-A ×2',JUSBC1:'前置 Type-C',SATA_P34:'SATA_P3 / P4',DIMMA2:'DIMMA2',DIMMB2:'DIMMB2',USB_C3:'Type-C',USB_C1:'USB4 端口 1',USB_C2:'USB4 端口 2',HDMI:'HDMI 2.1',RJ45:'RJ45',IO_USB1:'USB-A ×2',RTS5420:'RTS5420',IO_USB2:'USB-A ×2',IO_USB3:'USB-A ×2'}
export const drives={
 M2_1:{p:[215.3,124],axis:[0,-1],sizes:[60,80],cover:'COVER1',source:'AM5',z:7.49},
 M2_2:{p:[60.2,163.7],axis:[1,0],sizes:[60,80],cover:'COVER2',source:'AM5',z:9.3},
 M2_3:{p:[124.9,200.45],axis:[-1,0],sizes:[60,80],cover:'COVER34',source:'PCH1',z:7.11},
 M2_4:{p:[137.1,224],axis:[-1,0],sizes:[80,110],cover:'COVER34',source:'PCH2',z:7.11},
 M2_5:{p:[90.6,264],axis:[1,0],sizes:[60,80],cover:'COVER5',source:'PCH2',z:7.49}
}
export const banks={DDR5:['DIMMA2','DIMMB2'],PCIE:['PCI_E1','PCI_E2','PCI_E3','PCI_E4'],M2:Object.keys(drives),PCH:['PCH1','PCH2'],USB4:['USB_C1','USB_C2','ASM4242']}
export const aliases={SOCKET_CAP:'AM5',LOAD_PLATE:'AM5',AM5_BRACKET_A:'AM5',AM5_BRACKET_B:'AM5',COVER1:'M2_1',COVER2:'M2_2',COVER34:'M2',COVER5:'M2_5',TRAY1:'M2_1',TRAY2:'M2_2',TRAY3:'M2_3',TRAY4:'M2_4',TRAY5:'M2_5',PCH_SINK:'PCH',WIFI_CAN:'WIFI',M2_WIFI1:'WIFI',USB_COOLER:'ASM4242',ANTENNA:'WIFI',IO_ARMOR:'IO_SHIELD',VRM_TOWER:'VRM_L',VRM_BEAM:'VRM_T',EZ_TRIM:'EZ_RELEASE'}
export const controlsFor=id=>id==='AM5'?['gpu','shared']:['PCH','PCH2'].includes(id)?['lower']:['M2_2','USB4','USB_C1','USB_C2','ASM4242'].includes(id)?['shared']:['M2_5','PCI_E3'].includes(id)?['lower']:['PCI_E1','PCI_E2'].includes(id)?['gpu']:id==='M2'?['shared','lower']:id==='PCIE'?['gpu','lower']:[]
export function compute(profile){
 const s=selectProfile(profile,'cpu',profile.cpu)
 const full=s.cpu==='full',tiny=s.cpu==='low',dual=full&&s.gpu==='dual',ssd=s.lower==='ssd',share=s.shared==='split'
 const gen=full?5:4,e1=full?(dual?8:16):tiny?4:8,e2=dual?8:0,m2=tiny||s.shared==='usb'?0:share?2:4
 const asm=tiny?2:share?2:s.shared==='ssd'?0:4
 const map={}
 function bus(parent,id,label,speed,reason='',on=true,tentative=false){
  return map[id]={parent,id,label:label||id,tag:speed,reason,on,lanes:null,tentative}
 }
 function pcie(parent,id,gen,count,reason='',tentative=false){
  const label=count?'PCIe '+gen+'.0 ×'+count:'未分配'
  bus(parent,id,label,count?gen:'off',reason,count>0,tentative)
  map[id].lanes=count;map[id].gen=gen
 }
 bus(null,'AM5',cpus[s.cpu],'up')
 pcie('AM5','PCI_E1',gen,e1)
 pcie('AM5','PCI_E2',gen,e2,e2?'与 PCI_E1 各用八条通道。':full?'切换为双卡可获得 ×8。':'当前处理器不提供第二长槽通道。')
 pcie('AM5','M2_1',gen,4)
 pcie('AM5','M2_2',gen,m2,tiny?'当前处理器不支持 M2_2。':m2===0?'此方案假定槽位留空，将通道留给 USB4。':share?'装入 SSD 时，手册明确 USB4 上联降至 ×2。此处按余下两条通道推定 SSD 宽度。':'在 BIOS 强制 M2_2 ×4 会关闭两个 USB4 接口。',share)
 pcie('AM5','ASM4242',4,asm,asm?tiny?'当前处理器将 USB4 的上联限制为 PCIe 4.0 ×2。':share?'两只接口共用一个控制器，上联为 PCIe ×2。':'M2_2 空置时按控制器四通道配置示意。':'M2_2 独占 ×4，USB4 已停用。',asm===4)
 for(const id of ['USB_C1','USB_C2'])bus('ASM4242',id,asm?'USB4 · 40 Gbps':'停用',asm?'usb4':'off',asm?'40 Gbps 为外部接口标称值，两口共用一个 PCIe 上联。':'改为同时使用或 USB4 优先可恢复。',asm>0)
 bus('AM5','USB_C3','USB 10 Gbps','usb')
 bus('AM5','HDMI','8K · 60 Hz','std','取决于处理器的内置图形能力。')
 bus('AM5','DIMMA2','通道 A · 1DPC','mem','通道 A 只接一条插槽。')
 bus('AM5','DIMMB2','通道 B · 1DPC','mem','通道 B 只接一条插槽。')
 for(const [n,p]of [['PCH1','AM5'],['PCH2','PCH1']]){
  bus(p,n,'PCIe ×4','up','第 83 页架构图明确标出 ×4，未单独标注互联代际。')
  map[n].lanes=4
 }
 pcie('PCH1','M2_3',4,4)
 bus('PCH1','SATA_P34','2 × 6 Gb/s','std')
 bus('PCH1','RTL8126','5 GbE','std','5 GbE 为网络接口速率。芯片组到网卡的具体电气宽度未在手册给出。')
 bus('RTL8126','RJ45','5 GbE','std')
 bus('PCH1','WIFI','Wi-Fi 7 · BT 5.4','std','E 键竖装模块。无线与蓝牙的逻辑归属按架构图标出。')
 bus('PCH1','ALC4080','7.1 声道 · USB','usb')
 for(const id of ['IO_AUDIO','JAUD1'])bus('ALC4080',id,id==='JAUD1'?'前置音频':'模拟 / 光纤','std')
 for(const id of ['IO_USB1','LAN_USB'])bus('PCH1',id,'2 × 10 Gbps','usb')
 bus('PCH1','RTS5420','USB · 10 Gbps','usb','四个 Type-A 共用 USB Hub，不等于四条独立上联。')
 for(const id of ['IO_USB2','IO_USB3'])bus('RTS5420',id,'2 × 10 Gbps','usb')
 pcie('PCH2','M2_4',4,4)
 pcie('PCH2','M2_5',4,ssd?4:0,ssd?'装入 SSD 后，PCI_E3 停用。':'PCI_E3 优先，M2_5 停用。')
 pcie('PCH2','PCI_E3',4,ssd?0:4,ssd?'切换 BIOS 分配给 PCI_E3 将关闭 M2_5。':'PCI_E3 已启用，M2_5 停用。')
 pcie('PCH2','PCI_E4',3,4)
 bus('PCH2','JUSBC1','20 Gbps · PD 60W','usb','供电达到 60 W 需要接入 PD_PWR1。')
 for(const id of ['JUSB1','JUSB2'])bus('PCH2',id,'2 × 5 Gbps','usb','前置速率取自手册第 19、54 页和官网规格。第 83 页配图将其标为 10 Gbps。')
 for(const id of ['JUSB3','JUSB4'])bus('PCH2',id,'2 × USB 2.0','usb')
 return map
}
export function chain(top,id,include=true){
 if(!top[id])return []
 const a=include?[id]:[]
 let n=top[id].parent
 while(n&&a.length<7){a.unshift(n);n=top[n]?.parent}
 return a
}
export function pathways(top,id){
 const keys=banks[id]||[id]
 const active=new Set()
 if(!id)return active
 for(const k of keys){
  if(!top[k])continue
  for(const q of chain(top,k))active.add(q)
  if(['AM5','PCH1','PCH2','RTS5420','ASM4242','RTL8126','ALC4080'].includes(k)){
   for(const c of Object.values(top))if(c.parent===k)active.add(c.id)
  }
 }
 if(id==='AM5')active.add('PCH2')
 return active
}
export const ports=['IO_SHIELD','IO_USB1','IO_USB2','IO_USB3','IO_KEYS','HDMI','USB_C1','USB_C2','USB_C3','PS2','RJ45','LAN_USB','ANTENNA','IO_AUDIO']
export const mm=([x,y,z=2])=>[x+11.2,y+12,z-18.3]
export const badges=[
 ['AM5','CPU 插座',130.4,90.8,9],['DDR5','双通道内存',192.1,53.11,18.34],['IO_SHIELD','后置 I/O',25.38,73.57,42.54],['M2','五个 M.2',121.65,162.42,16.94],['PCH','双芯片组',185.54,216.14,14.9],['PCIE','PCIe 扩展',65.18,243.7,13.9]
]
