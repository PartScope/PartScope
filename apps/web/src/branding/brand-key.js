// Used by both the product header and the workshop's pre-publication notice.
export function brandKey(value){
 return String(value||'').normalize('NFKC').toLowerCase().replace(/[^a-z0-9\p{Script=Han}]/gu,'')
}
