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
