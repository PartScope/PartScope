export function asset(
  p?: { cover?: string; portrait?: string; assembly?: { cover?: string } } | null,
): string {
  return p?.cover || p?.portrait || p?.assembly?.cover || './mark.svg'
}
