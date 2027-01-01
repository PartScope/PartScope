import { present } from './shared.ts'
import { useState } from 'react'
import { createRoot } from 'react-dom/client'
import '../../src/styles.css'
import { BayPicker, useBayPicker } from '../../src/features/atlas/BayPicker.tsx'
window.bootBay = (rows, id) => {
  function Demo() {
    const [active, setActive] = useState(id)
    const model = rows.find((p) => p.id === active)
    const picker = useBayPicker(present(model), rows)
    window.showModel = setActive
    window.activeBayPicker = () => present(picker)
    return (
      <div className="workspace" style={{ height: '100vh' }}>
        <section className="stage" />
        <section className="inspector">
          <div className="tabbody">
            <BayPicker picker={picker} />
          </div>
        </section>
      </div>
    )
  }
  createRoot(present(document.getElementById('root'))).render(<Demo />)
}
