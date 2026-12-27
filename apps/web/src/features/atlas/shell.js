// Part indices are shared by the inspector, camera shots, labels and links.
// The compact catalog has areas and a rig. A loaded viewer also has mesh
// owners and its own shell definition, which takes precedence.
export function atlasShell(p, bare = false) {
  const info = p?.rig?.info
  const shell = p?.scene?.shellOff ?? info?.shellOff
  const stockLength = shell?.stockLength ?? info?.length
  if (!Array.isArray(shell?.ids) || !shell.ids.length || !p.parts?.length) return null
  if (!Number.isFinite(shell.length) || !Number.isFinite(stockLength) || shell.length <= 0 || stockLength < shell.length) return null

  const areas = p.detail ?? p.assembly?.areas ?? p.scene?.parts
  if (areas?.length !== p.parts.length) return null
  const owners = areas.map((area) => area.part ?? area.id)
  const available = new Set(p.data?.components?.map((part) => part.id) ?? owners)
  if (shell.ids.some((id) => typeof id !== 'string' || !id || !available.has(id))) return null
  const removed = new Set(shell.ids)
  if (owners.every((id) => removed.has(id))) return null
  const hidden = bare ? removed : new Set()
  const blocked = (i) => hidden.has(owners[i])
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
    step(index, delta) {
      for (let d = 1; d <= n; d++) {
        const next = (index + n + d * delta) % n
        if (!blocked(next)) return next
      }
      return -1
    },
  }
}
