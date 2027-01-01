import type { BuildConfig } from '@partscope/fit/types'
import { present } from './shared.ts'
import { useState } from 'react'
import { createRoot } from 'react-dom/client'
import { hardwareIcons } from '../../src/features/builder/hardware-icons.ts'
import type { HardwareRole } from '@partscope/fit/types'
import type { Panel, Choice } from '../../src/features/builder/types.ts'
import { studioPreset } from '@partscope/renderer/assembly/sync'
import useWiringTrial from '../../src/features/builder/useWiringTrial.ts'
import { createRouteProgress } from '../../src/features/builder/route-progress.ts'

import { inventory, presets } from '@partscope/fit/inventory'
import { evaluate } from '@partscope/fit/selection'
import '../../src/styles.css'
import Selector from '../../src/features/builder/Selector.tsx'
import '../../src/features/builder/builder.css'
window.bootSelector = (products, initialRecent) => {
  const index = inventory(products)
  function Demo() {
    const [config, change] = useState<BuildConfig>({
      cpu: present(presets[0]).config.cpu,
      board: present(presets[0]).config.board,
    })
    const [active, setActive] = useState<HardwareRole>(initialRecent === 'delayed' ? 'cpu' : 'board')
    const recent = initialRecent === 'delayed' ? active === 'board' : initialRecent
    const [check, setCheck] = useState<Panel>(false)
    const choose = (value: Choice) => setActive(typeof value === 'string' ? value : value.role)
    const wiring = useWiringTrial(config, null, false, change)
    const [routeProgress] = useState(createRouteProgress)
    const result = evaluate(index, config)
    window.selectRole = choose
    return (
      <div className="fitApp" data-pane="pick" style={{ height: '100vh' }}>
        <header className="fitHead" />
        <div className="fitList" />
        <div className="fitCenter" />
        <Selector
          {...{ active, choose, config, result, index, change, check, setCheck }}
          initialRecent={recent}
          icons={hardwareIcons}
          wiring={wiring}
          studio={studioPreset()}
          routeProgress={routeProgress}
          fanFocus={null}
          gpuFocus={null}
          diskFocus={null}
          openCamera={() => {}}
          openLights={() => {}}
          adjust={() => {}}
          report={null}
          edit={(q) => change({ ...config, ...q })}
        />
      </div>
    )
  }
  createRoot(present(document.getElementById('root'))).render(<Demo />)
}
