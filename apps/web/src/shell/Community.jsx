import React from 'react'
import { ArrowUpRight, Box, CodeXml, GitPullRequest, MessageSquare, ScanSearch, ClipboardPlus } from 'lucide-react'
import './community.css'

const program='https://github.com/PartScope/PartScope'
const models=program+'-Models'
const revision=import.meta.env.VITE_PARTSCOPE_REVISION
const version=/^[0-9a-f]{40}$/.test(revision)?revision:''
function url(value,hosts) {
  if (!value) return ''
  try {
    const target=new URL(value)
    if (target.protocol!=='https:'||target.username||target.password||target.port) return ''
    if (hosts && !hosts.includes(target.hostname)) return ''
    return target.href
  } catch {return ''}
}
const source=url(import.meta.env.VITE_PARTSCOPE_SOURCE)||program+(version?'/tree/'+version:'')
const profiles=[
  ['哔哩哔哩',url(import.meta.env.VITE_PARTSCOPE_BILIBILI,['space.bilibili.com','www.bilibili.com','bilibili.com'])],
  ['爱发电',url(import.meta.env.VITE_PARTSCOPE_AFDIAN,['afdian.com','www.afdian.com','afdian.net'])],
  ['X',url(import.meta.env.VITE_PARTSCOPE_X,['x.com','www.x.com','twitter.com'])],
  ['Patreon',url(import.meta.env.VITE_PARTSCOPE_PATREON,['www.patreon.com','patreon.com'])],
].filter(([,href])=>href)
const external={target:'_blank',rel:'noopener noreferrer'}
function Entry({href,icon:Icon,title,children}){
  return <a href={href} {...external}>
    <Icon aria-hidden="true"/><span><b>{title}</b><small>{children}</small></span>
    <ArrowUpRight aria-hidden="true"/>
  </a>
}
export function Community(){
  return <div className="psCommunity">
    <section aria-label="开源仓库">
      <Entry title="获取本版本源码" icon={CodeXml} href={source}>
        AGPL-3.0-only{version?' · '+version.slice(0,8):''}
      </Entry>
      <Entry title="硬件模型库" icon={Box} href="https://partscope-models.madtom.us/">原创模型 · CC BY-SA 4.0</Entry>
    </section>
    <h3>参与共创</h3>
    <section aria-label="参与共创">
      <Entry title="提交模型需求" icon={ClipboardPlus} href={models+'/issues/new?template=request.yml'}>单件或整机</Entry>
      <Entry title="反馈模型问题" icon={ScanSearch} href={models+'/issues/new?template=model-fix.yml'}>指出尺寸、结构或装配差异</Entry>
      <Entry title="贡献模型" icon={GitPullRequest} href={models+'/blob/main/CONTRIBUTING.md'}>建模指南、检查与合并流程</Entry>
      <Entry title="社区讨论" icon={MessageSquare} href={program+'/discussions'}>提问、交流装机方案与建议</Entry>
    </section>
    <p>GitHub 上的问题和需求公开可见。请勿填写联系方式或未公开的资料。维护者会评估每项需求。</p>
    {profiles.length>0&&<div className="psProfiles">{profiles.map(([name,href])=><a key={name} href={href} {...external}>{name}<ArrowUpRight/></a>)}</div>}
  </div>
}
