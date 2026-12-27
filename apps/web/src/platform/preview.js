export function asset(p) {
  return p?.cover || p?.portrait || p?.assembly?.cover || './mark.svg'
}
