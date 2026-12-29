import * as T from 'three'
import { trayPose } from '@partscope/fit/expansion-pose'

// A frame is shared by all occurrences of a drive. The parent stage owns
// transforms and picks. Each SKU owns just one set of buffers and textures.
export function trayDrives({ base, items, draw, meshes, owners, changed }) {
  const stock = new Map(),
    attached = new Map()
  let units = [],
    failures = new Set(),
    closing = false
  function forget(owner) {
    const instance = attached.get(owner)
    if (!instance) return
    instance.holder.removeFromParent()
    for (let i = meshes.length - 1; i >= 0; i--) {
      if (meshes[i].trayInstance !== instance) continue
      const q = meshes.splice(i, 1)[0]
      owners.delete(q.mesh)
      q.mesh.material = q.original
    }
    attached.delete(owner)
  }
  function proxy(d) {
    const size = d.size
    if (!size?.every((x) => Number.isFinite(x) && x > 0) || size.length !== 3) throw Error('盘体尺寸不完整')
    const box = new T.BoxGeometry(...size)
    const hull = new T.Mesh(
      box,
      new T.MeshStandardMaterial({
        color: 0x36c8b7,
        transparent: true,
        opacity: 0.27,
        depthWrite: false,
        roughness: 0.46,
      }),
    )
    const frame = new T.LineSegments(new T.EdgesGeometry(box), new T.LineBasicMaterial({ color: 0x79ecde }))
    hull.add(frame)
    return {
      group: hull,
      anchors: { center: new T.Vector3() },
      dispose() {
        frame.geometry.dispose()
        frame.material.dispose()
        box.dispose()
        hull.material.dispose()
      },
    }
  }
  function bind(unit, asset) {
    const { key, seat, info } = unit
    const parent = items.get(key)
    const pose = trayPose(seat, info)
    if (!parent || !pose) throw Error('托盘定位失败')
    const holder = new T.Group()
    const disk = asset.group.clone(true)
    const hidden = new Set(
      [...(asset.data?.skill?.defaultHidden || []), ...(info.fitHidden || [])].map((id) => id.toLowerCase()),
    )
    const anchor = seat.m2 ? asset.anchors.plug : pose.datum || asset.anchors.center
    if (!anchor?.isVector3) throw Error('缺少硬盘装配基准')
    disk.position.copy(anchor).negate()
    disk.traverse((o) => {
      if (hidden.has((o.userData.partscopeId || o.name || '').toLowerCase())) o.visible = false
    })
    holder.add(disk)
    holder.scale.setScalar(0.001)
    holder.quaternion.copy(pose.rot)
    // The tray may have moved before a model finished streaming. Account
    // for the current explosion displacement exactly once before attaching.
    const tray = parent.node
    holder.position
      .copy(pose.center)
      .multiplyScalar(0.001)
      .add(tray.getWorldPosition(new T.Vector3()))
      .sub(parent.base)
    holder.updateMatrixWorld(true)
    tray.attach(holder)
    const instance = {
      holder,
      src: unit.src,
      drive: unit.product?.id,
      displaced: seat.hide || [],
    }
    attached.set(key, instance)
    holder.traverseVisible((o) => {
      if (!o.isMesh) return
      owners.set(o, key)
      meshes.push({
        mesh: o,
        owner: key,
        original: o.material,
        highlight: o.material,
        trayInstance: instance,
      })
    })
  }
  function report() {
    if (closing) return
    changed({
      ready: [...attached.keys()],
      drives: [...attached.values()].map((a) => a.drive).filter(Boolean),
      displaced: [...new Set([...attached.values()].flatMap((a) => a.displaced))],
      pending: units.length - attached.size - failures.size,
      failed: [...failures],
    })
  }
  function finish(src, source, record) {
    if (closing || stock.get(src) !== record) {
      source?.dispose()
      return
    }
    record.asset = source
    for (const u of units)
      if (u.src === src && !attached.has(u.key)) {
        try {
          if (!source) throw Error('盘体加载失败')
          bind(u, source)
        } catch {
          forget(u.key)
          failures.add(u.key)
        }
      }
    if (!source) stock.delete(src)
    report()
  }
  async function load(u, record) {
    const signal = record.ctl.signal
    let asset
    try {
      if (u.product) {
        const { readModel } = await import('../assembly/models.js')
        signal.throwIfAborted()
        asset = await readModel(u.product, signal, draw, { base, aniso: 8, compact: true })
      } else asset = proxy(u.info)
    } catch {
      asset = null
    }
    finish(u.src, asset, record)
  }
  function reconcile(selection) {
    units = selection
    failures = new Set()
    for (const [owner, instance] of attached)
      if (!units.some((u) => u.key === owner && u.src === instance.src)) forget(owner)
    for (const [src, record] of stock)
      if (!units.some((u) => u.src === src)) {
        stock.delete(src)
        record.ctl.abort()
        record.asset?.dispose()
      }
    const start = new Map()
    for (const u of units) {
      const record = stock.get(u.src)
      if (!record) {
        const entry = { ctl: new AbortController() }
        stock.set(u.src, entry)
        start.set(u, entry)
      } else if (record.asset && !attached.has(u.key)) {
        try {
          bind(u, record.asset)
        } catch {
          forget(u.key)
          failures.add(u.key)
        }
      }
    }
    report()
    for (const [unit, record] of start) void load(unit, record)
  }
  return {
    reconcile,
    close() {
      closing = true
      for (const owner of attached.keys()) forget(owner)
      for (const entry of stock.values()) {
        entry.ctl.abort()
        entry.asset?.dispose()
      }
      stock.clear()
    },
  }
}
