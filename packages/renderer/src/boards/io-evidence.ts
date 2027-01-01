import type {
  HardwareProduct,
  IoLayer,
  ProfilePart,
  AtlasView,
  ModelComponent,
  Triple,
} from '@partscope/fit/types'
// Use the same PCB coordinate frame as the signed assembly. A different
// revision must be registered and ray-tested independently.
export function bindIoLayer(p: HardwareProduct, layer?: IoLayer) {
  if (!layer || !p.data || p.checking || p.data?.hash !== layer.baseline || p.data.ioLayer) return false
  const d = p.profile
  if (
    !d ||
    !('muxes' in d) ||
    layer.groups.some((g) => !d.muxes?.[g.key]) ||
    layer.parts.some((a) => p.data!.components.some((b) => a.id === b.id))
  )
    return false
  p.data.ioLayer = d.ioProof = layer
  const graph = layer.diagram
  if (graph) {
    const nodes = { ...d.edges, ...Object.fromEntries(d.hubs.map((h) => [h.key, h])) }
    // Do not turn a verified logical parent into a measured XY assignment.
    for (const [id, parent] of Object.entries(graph.verifiedLinks)) {
      if (nodes[id]?.parent !== parent) continue
      nodes[id].inferred = false
      nodes[id].logicalSource = layer.manual
      if (graph.unresolvedPositions.includes(id)) nodes[id].placementUnknown = true
    }
    ;(d.notes ??= {}).pch = graph.summary
    p.scopeNote = graph.scope
  }
  p.data.finishes = { ...p.data.finishes, ...layer.skins }
  const add = (
    part: ProfilePart & { label: string; title: string; description: string },
    main: AtlasView,
    sourceId: string,
  ) => {
    d.parts.push(part)
    p.parts.push([part.label, part.title, part.description])
    const route = d.shots[sourceId]?.route
    d.shots[part.id] = route ? { main, route } : { main }
  }
  for (const group of layer.groups) {
    const { key, ids, signal } = group,
      gate = d.muxes[key]!,
      graphics = key === 'graphics'
    const members = ids.map((id) => layer.parts.find((a) => a.id === id)!)
    const boardId = 'MUX_' + key.toUpperCase(),
      trace = graphics ? 'peg' : 'm2',
      sourceId = graphics ? 'PCIE1' : 'M2_2'
    const label = graphics ? 'PEG 切换阵列' : 'M.2 / USB4 切换阵列'
    const description = graphics
      ? '四颗 PS7101-S1。CPU 的 16 路显卡通道中，8 路直达主槽，另 8 路可切到第二槽。'
      : 'M.2_2 和双 USB4 控制器共享四路。背扫定位四处封装，微距只有一颗能完整辨读，其他三颗不标料号。'
    const note = description + ' 阵列位置取自背扫，通道序号与封装的逐一对应未公开。'
    const props = { view: 'back', group: '', source: layer.scan.url, grade: 'observed', trace, bank: key }
    const mean = (i: 0 | 1 | 2) => members.reduce((n, b) => n + b.center[i] / members.length, 0)
    const center: Triple = [mean(0), mean(1), mean(2)]
    const pose: AtlasView = {
      ...d.shots.SW_L!.main!,
      frame: '@tracks',
      direction: [0, 0.17, -1],
      up: [0, -1, 0],
      lit: [],
      target: ids[0],
      center,
      width: graphics ? 57 : 35,
      fitHeight: graphics ? 19 : 17,
    }
    add(
      {
        ...props,
        id: boardId,
        label,
        title: label + ' · 板背',
        kind: 'area',
        members: ids,
        near: ids,
        description: note,
      },
      pose,
      sourceId,
    )
    for (const a of members) {
      const { id, read, size, number, part, center } = a
      const name =
        (part || 'X1QFN · ' + (read === 'partial' ? '局部可读' : '仅外形')) +
        ' / ' +
        String(number).padStart(2, '0')
      const text =
        (read === 'full'
          ? '微距可辨 ' + part + '。'
          : read === 'partial'
            ? '微距只拍到部分封装，未补写丝印。'
            : '背扫确认外形和位置，微距未覆盖该颗。') +
        (graphics ? '8 × 5' : '2.5 × 2.5') +
        ' mm。' +
        (graphics ? '显卡通道切换阵列。' : 'M.2_2 / USB4 阵列。') +
        '编号按板正投影自左向右排列。'
      const item: ModelComponent = {
        id,
        label: name,
        kind: 'ic',
        parent: 'PCB',
        material: 'silicon',
        level: 'observed',
        side: 'back',
        center,
        size,
        angle: 0,
        hotspot: true,
        description: text,
        explode: [0, 0, -11],
      }
      p.data.components.push(item)
      d.pick[id] = id
      add(
        {
          ...props,
          id,
          label: name,
          title: name,
          kind: 'ic',
          anchor: center,
          description: text,
          read,
          source: read === 'shape' ? layer.scan.url : group.macro.url,
        },
        { ...pose, target: id, center, width: graphics ? 13 : 5.5, fitHeight: graphics ? 10 : 5.2 },
        sourceId,
      )
    }
    // 'lanes' describes the diagram's distribution across a bank. It is
    // deliberately not a claim about package pins or the order of actual nets.
    const packages = members.map((a) => ({
      part: a.id,
      center: a.center,
      size: a.size.slice(0, 2),
      lanes: group.width / ids.length,
      read: a.read,
    }))
    Object.assign(gate, {
      part: boardId,
      side: 'back',
      packages,
      verifiedBank: true,
      inferred: true,
      proof: group,
      note,
      signal,
      title: label,
      labelAt: [center[0] + (graphics ? 44 : 40), center[1] - 12, center[2]],
    })
    for (const k of Object.keys(gate.branches)) {
      for (const spec of d.wires[k] ?? []) {
        if (spec.tag?.[3]?.includes('Q-SW')) delete spec.tag
        for (const hop of spec.hops || []) {
          if (hop.gate !== key) continue
          const n = group.width / ids.length
          const slot = Math.floor(hop.input / n),
            pin = hop.input % n
          Object.assign(hop, { package: slot, pin, at: 1, illustrative: true })
          const path = spec.paths[hop.lane]!,
            a: Triple = [...packages[slot]!.center]
          a[0] += (pin - (n - 1) / 2) * 1.45
          spec.paths[hop.lane] = [path[0]!, a, path.at(-1)!]
        }
      }
    }
  }
  // The Q-SW symbol is documented electrically. No physical pad or waypoint
  // can be deduced from the block diagram.
  for (const k of ['lower', 'peg2']) {
    if (d.edges[k]) d.edges[k].logicalVia = 'Q-SW'
    for (const s of d.wires[k] || []) {
      delete s.tag
      if (!s.hops?.length) s.paths = s.paths.map((q) => [q[0]!, q.at(-1)!])
    }
  }
  return true
}
