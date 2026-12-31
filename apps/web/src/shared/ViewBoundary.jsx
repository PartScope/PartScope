import { $t, msgText } from '@partscope/i18n'
import React from 'react'
export class ViewBoundary extends React.Component{
 state={error:null,attempt:0}
 static getDerivedStateFromError(error){return {error}}
 render(){
  if(!this.state.error)return <React.Fragment key={this.state.attempt}>{this.props.children}</React.Fragment>
  return <section className="stage" style={{padding:'12% 8%',lineHeight:2.2}}><h2>{msgText('shell.couldnTLoadThe3dView')}</h2><p>{$t(this.state.error.message)}</p><button className="primary" onClick={()=>this.setState(x=>({attempt:x.attempt+1,error:null}))}>{msgText('shell.reloadModel')}</button></section>
 }
}
