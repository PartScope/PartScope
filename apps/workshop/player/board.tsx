import { msgText } from '@partscope/i18n'
import type { RegisteredBoard } from '../engine/profile.ts'
import type { ProductData } from './entry.ts'
import type { HardwareProduct } from '@partscope/fit/types'
type BoardData = RegisteredBoard & { catalog: Omit<HardwareProduct, 'parts' | 'id' | '_bundle'> }
type StandaloneProduct = HardwareProduct & { data: ProductData; profile: BoardData; modelUrl: string }
import { useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { Box, Download } from 'lucide-react'
import { Stage } from '@site/features/atlas/Stage.tsx'
import { ProductInfo } from '@site/features/atlas/ProductInfo.tsx'
import { ViewBoundary } from '@site/shared/ViewBoundary.tsx'
import { validateProfile } from '../standard/board.ts'
import { setupOffline } from './offline.ts'
import '@site/styles.css'
import './board.css'
const read = async <T,>(file: string): Promise<T> => {
  const r = await fetch('./' + file)
  if (!r.ok) throw Error(msgText('atlas.playerFileError', file))
  return r.json()
}
const host = document.getElementById('page')
if (!host) throw new Error('Player root missing')
const root = createRoot(host)
function Board({ p, def }: { p: StandaloneProduct; def: BoardData }) {
  const chosen = () => {
    const id = decodeURIComponent(location.hash.slice(1)).split('/').at(-1) ?? ''
    return /^\d+$/.test(id) && p.parts[+id] ? +id : def.parts.findIndex((q) => q.id === id)
  }
  const [selected, choose] = useState(chosen),
    [full, setFull] = useState(false),
    [tab, setTab] = useState(0)
  const [partQuery, setPartQuery] = useState(''),
    [notice, status] = useState('')
  const install = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    const sync = () => choose(chosen())
    window.addEventListener('hashchange', sync)
    setupOffline(install.current).catch(() => {})
    return () => window.removeEventListener('hashchange', sync)
  }, [])
  const setSelected = (i: number) => {
    choose(i)
    const next = i >= 0 ? '#' + p.id + '/' + i : '#' + p.id
    if (next !== location.hash) history.pushState({}, '', next)
  }
  async function share() {
    try {
      await navigator.clipboard.writeText(location.href)
      status(msgText('atlas.playerCopySuccess'))
    } catch {
      status(msgText('atlas.playerCopyFallback'))
    }
    setTimeout(() => status(''), 2400)
  }
  return (
    <div className="app singleBoard">
      <header className="header">
        <button className="boardLink" onClick={() => setSelected(-1)}>
          <Box />
          PartScope
        </button>
        <span>
          {p.brand} · {p.name}
        </span>
        <small>v{p.data.version}</small>
        <button ref={install} hidden>
          {msgText('atlas.offlineSave')}
        </button>
      </header>
      <main className="workspace">
        <Stage {...{ p, selected, setSelected, full, setFull }} />
        <ProductInfo
          {...{ p, selected, setSelected, tab, setTab, partQuery, setPartQuery, share, def }}
          standalone
        >
          <div className="actions">
            <button
              className="primary"
              onClick={() => {
                setSelected(-1)
                setTab(0)
              }}
            >
              {msgText('atlas.wholeBoard')}
            </button>
            <a
              className="icon"
              download={p.id + '.glb'}
              href="./model.glb"
              aria-label={msgText('atlas.downloadModelGlb')}
            >
              <Download />
            </a>
          </div>
        </ProductInfo>
      </main>
      {notice && (
        <div className="notice" role="status">
          {notice}
        </div>
      )}
    </div>
  )
}
async function start() {
  const [data, def] = await Promise.all([read<ProductData>('product.json'), read<BoardData>('board.json')])
  const issues = validateProfile(def, data)
  if (issues[0]) throw Error(issues[0].message)
  window.PS_ASSETS = {
    studio: './world/studio.hdr',
    [data.id + '-preview']: data.preview
      ? './preview.webp'
      : "data:image/svg+xml,%3Csvg%20xmlns='http://www.w3.org/2000/svg'/%3E",
  }
  const p: StandaloneProduct = {
    ...def.catalog,
    id: data.id,
    brand: def.catalog.brand || data.manufacturer,
    profile: def,
    data,
    parts: def.parts.map(({ label, title, description }) => [label ?? '', title ?? '', description ?? '']),
    modelUrl: './model.glb',
    _bundle: { version: data.version, source: './' },
  }
  document.title = p.name + ' · PartScope'
  root.render(
    <ViewBoundary>
      <Board {...{ p, def }} />
    </ViewBoundary>,
  )
}
start().catch((e: unknown) =>
  root.render(
    <div className="boot">
      <h2>{msgText('atlas.playerLoadFailure')}</h2>
      <p>{e instanceof Error ? e.message : String(e)}</p>
      <p>{msgText('atlas.servePlayerDirectory')}</p>
    </div>,
  ),
)
