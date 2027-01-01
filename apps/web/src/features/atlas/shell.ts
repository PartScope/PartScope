// Part indices are shared by the inspector, camera shots, labels and links.
// The compact catalog has areas and a rig. A loaded viewer also has mesh
// owners and its own shell definition, which takes precedence.
type ShellSpec = { ids: string[] | null; length: number; stockLength?: number; note?: string }
type Owner = { id: string; part?: string }
type ShellProduct = {
  rig?: { info?: { shellOff?: ShellSpec; length?: number } }
  scene?: { shellOff?: ShellSpec; parts?: Owner[] }
  parts: string[][]
  detail?: Owner[]
  assembly?: { areas: Owner[] }
  data?: { components: { id: string }[] }
}
export type AtlasShell = NonNullable<ReturnType<typeof atlasShell>>
export function atlasShell(p: ShellProduct, bare = false) {
  const info = p?.rig?.info
  const shell = p?.scene?.shellOff ?? info?.shellOff
  const stockLength = shell?.stockLength ?? info?.length
  if (!Array.isArray(shell?.ids) || !shell.ids.length || !p.parts?.length) return null
  if (
    stockLength === undefined ||
    !Number.isFinite(shell.length) ||
    !Number.isFinite(stockLength) ||
    shell.length <= 0 ||
    stockLength < shell.length
  )
    return null

  const areas = p.detail ?? p.assembly?.areas ?? p.scene?.parts
  if (areas?.length !== p.parts.length) return null
  const owners = areas.map((area) => area.part ?? area.id)
  const available = new Set(p.data?.components?.map((part) => part.id) ?? owners)
  if (shell.ids.some((id) => typeof id !== 'string' || !id || !available.has(id))) return null
  const removed = new Set(shell.ids)
  if (owners.every((id) => removed.has(id))) return null
  const hidden = bare ? removed : new Set<string>()
  const blocked = (i: number) => hidden.has(owners[i] ?? '')
  const n = owners.length
  return {
    bare: !!bare,
    length: shell.length,
    stockLength,
    currentLength: bare ? shell.length : stockLength,
    note: shell.note || info?.shellOff?.note || '',
    hidden,
    blocked,
    count: owners.reduce((count, _, i) => count + Number(!blocked(i)), 0),
    step(index: number, delta: number) {
      for (let d = 1; d <= n; d++) {
        const next = (index + n + d * delta) % n
        if (!blocked(next)) return next
      }
      return -1
    },
  }
}
