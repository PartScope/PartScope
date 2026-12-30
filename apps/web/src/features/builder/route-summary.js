// The solver can rule out a route, or lack enough connector information to
// check it. Keep these states distinct on the canvas, list and detail tabs.
export function routeStatus(report,config){
 const current=!!report&&report.config===config
 const error=current?report.error:undefined
 const waiting=!current||!!report.waiting?.length||!!report.routing
 const rows=waiting||error?[]:[...report.hoses||[],...report.wires||[]]
 const issues=rows.filter(row=>!row.ok)
 const pending=issues.filter(l=>l.unassessed).length
 const disconnected=issues.length-pending
 const connected=rows.length-issues.length
 const summary=[disconnected&&disconnected+' 条未接通',pending&&pending+' 条待核实'].filter(Boolean).join(' · ')
 return {rows,waiting,error,issues,pending,disconnected,connected,summary}
}
export const routesFor=(report,config)=>routeStatus(report,config).rows

// A cable result only knows about endpoints that made it into the installed
// scene. One unresolved seat can disappear even when its sibling is valid.
export function wiringGaps(result,config,roles){
 const gaps=new Set([...result.unplaced||[]].filter(key=>roles.includes(key)))
 for(const key of roles)if(config[key]&&!result.rows?.[key])gaps.add(key)
 for(const fan of result.fit?.fanSet||[])if(fan.blocked||!fan.row)gaps.add('fan')
 for(const swap of result.fit?.rotors||[])if(swap.reason)gaps.add(swap.owner)
 return [...gaps]
}
