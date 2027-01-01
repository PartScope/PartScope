import { present, catalog } from './shared.ts'
import { useState } from 'react'
import { createRoot } from 'react-dom/client'
import { Stage } from '../../src/features/atlas/Stage.tsx'
import Builder from '../../src/features/builder/Builder.tsx'
import '../../src/styles.css'
import '../../src/shell/workspace.css'

const products = await catalog('/words.json')
const p = present(products[0])
function Demo() {
  const [selected, setSelected] = useState(-1)
  return <Stage p={p} selected={selected} setSelected={setSelected} />
}
localStorage.setItem('partscope.rig.studio.v1', JSON.stringify({ quality: 'compact' }))
const route = { area: 'build' as const, id: 'list', tab: location.hash.split('/').at(-1) }
createRoot(present(document.getElementById('root'))).render(
  location.hash.startsWith('#build/') ? (
    <Builder revision={1} products={products} route={route} notify={() => {}} />
  ) : (
    <Demo />
  ),
)
