import type { Object3D } from 'three'
import type { TrayContext } from '@partscope/renderer/studio/types'
import { present, catalog } from './shared.ts'
import { useState } from 'react'
import { createRoot } from 'react-dom/client'
import { Stage } from '../../src/features/atlas/Stage.tsx'
import { ProductInfo } from '../../src/features/atlas/ProductInfo.tsx'
import { useBayPicker } from '../../src/features/atlas/BayPicker.tsx'
import { readModel } from '@partscope/renderer/assembly/models'
import { trayDrives } from '@partscope/renderer/studio/tray-drives'
import { Box3, Vector3 } from 'three'
import '../../src/styles.css'
import '../../src/features/atlas/atlas.css'
import '../../src/shell/shell.css'
import '../../src/shell/workspace.css'

const products = await catalog('/model-text.json')
const p = present(products[0])
function Demo() {
  const [selected, setSelected] = useState(-1)
  const [tab, setTab] = useState(0)
  const [partQuery, setPartQuery] = useState('')
  const bayPicker = present(useBayPicker(p, products))
  const common = { p, selected, setSelected, bayPicker }
  window.picker = bayPicker
  return (
    <section className="workspace" style={{ height: '100vh' }}>
      <Stage {...common} />
      <ProductInfo
        {...common}
        products={products}
        tab={tab}
        setTab={setTab}
        partQuery={partQuery}
        setPartQuery={setPartQuery}
        share={() => {}}
      />
    </section>
  )
}
createRoot(present(document.getElementById('root'))).render(<Demo />)

// Load the exported GLB at its authored scale, attach via the same streaming
// path as the stage and measure actual meshes in world millimetres.
window.measure = async () => {
  const u = present(window.picker.units[0])
  const host = await readModel(p, new AbortController().signal, () => {})
  host.group.scale.setScalar(1)
  host.group.updateMatrixWorld(true)
  const component = (id: string) =>
    present(
      host.group.getObjectByProperty('name', id) ||
        (() => {
          let found: Object3D | undefined
          host.group.traverse((n) => {
            if (n.userData.partscopeId === id) found = n
          })
          return found
        })(),
    )
  const lid = new Box3().setFromObject(component('lid'), true)
  const node = component(u.key)
  const items = new Map([[u.key, { node, base: node.getWorldPosition(new Vector3()) }]])
  const meshes: TrayContext['meshes'] = []
  let mounted: ReturnType<typeof trayDrives> | undefined
  const ready = new Promise<void>((resolve, reject) => {
    mounted = trayDrives({
      base: location.href,
      items,
      meshes,
      owners: new WeakMap(),
      draw: () => {},
      changed: (s) => {
        if (s.failed.length) reject(Error('attach failed'))
        if (s.ready.length) resolve()
      },
    })
    mounted.reconcile([{ key: u.key, src: u.row.id, info: u.row.info, product: u.row.product, seat: u.tray }])
  })
  try {
    await ready
    host.group.updateMatrixWorld(true)
    const drive = present(present(meshes[0]).trayInstance).holder
    const box = new Box3().setFromObject(drive, true)
    const center = drive.getWorldPosition(new Vector3()).multiplyScalar(1000).toArray()
    const datum = new Vector3(...present(u.row.info.dock).at)
      .multiplyScalar(0.001)
      .applyMatrix4(present(drive.children[0]).matrixWorld)
      .multiplyScalar(1000)
      .toArray()
    return {
      center,
      datum,
      min: box.min.multiplyScalar(1000).toArray(),
      max: box.max.multiplyScalar(1000).toArray(),
      clearance: lid.min.z * 1000 - box.max.z,
    }
  } finally {
    mounted?.close()
    host.dispose()
  }
}
