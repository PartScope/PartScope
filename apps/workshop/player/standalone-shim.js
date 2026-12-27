export const profileFor=p=>p?.profile
export const indexFor=(d,role)=>d?.parts.findIndex(q=>q.id===(d.targets[role]||role))??-1
export const mountView=()=>null
